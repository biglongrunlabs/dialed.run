import ts from "typescript";
import { describe, expect, it } from "vitest";

import { attributeOf, type Element, tagOf } from "./jsx-tree";
import { elementsIn, namedAs } from "./routes";
import {
  appTree,
  declaredBy,
  SourceTree,
  takenBy,
  unwrapped,
  wordsIn,
} from "./source-tree";

/**
 * Rules 03 and 06 of `design/Accessibility Contract.dc.html`, asked of the
 * markup rather than of the stylesheet.
 *
 * `test/ui/a11y-css.dom.test.tsx` pins what `target` and the focus ring
 * *mean*. Neither that file nor any component test can say **every**
 * tappable thing carries one — happy-dom applies no stylesheet, so a
 * rendered element cannot be measured, and a component test only ever sees
 * the components somebody remembered to write a test for. "Every" is a
 * question about the source, so it is asked of the source: every `.tsx`
 * file the app ships.
 */

const TAPPED = new Set(["button", "a", "Link", "summary", "label"]);
const CONTROLS = new Set(["input", "select", "textarea"]);

interface Target {
  readonly path: string;
  readonly line: number;
  readonly tag: string;
  readonly element: Element;
}

/**
 * **A `<label>` is a target only when it wraps its own control.** The
 * caption above a `FormField`'s box is a `<label htmlFor>` pointing at an
 * input somewhere else — growing that to 44px would put 20px of white space
 * under every field caption in the app. A label the runner can actually tap
 * is one the control is inside of, whether it writes the control itself or
 * is handed it, which is what one with no `htmlFor` says.
 */
function isCaption(element: Element): boolean {
  return (
    attributeOf(element, "htmlFor") !== undefined &&
    elementsIn(element).every((inner) => !CONTROLS.has(tagOf(inner)))
  );
}

/**
An email's own `<Link>`: it is no screen's, and has no stylesheet to wear.
*/
function isInAnEmail(file: ts.SourceFile, element: Element): boolean {
  const tag = tagOf(element);
  return takenBy(file).some(
    ({ local, from }) => local === tag && from.startsWith("@react-email/"),
  );
}

/**
Every interactive element of a tree, by the tag its own module names it.
*/
function targetsIn(tree: SourceTree): Target[] {
  return tree.naming("<").flatMap((file) =>
    elementsIn(file)
      .filter((element) => !isInAnEmail(file, element))
      .map((element) => ({ element, tag: namedAs(file, tagOf(element)) }))
      .filter(
        ({ element, tag }) =>
          TAPPED.has(tag) && !(tag === "label" && isCaption(element)),
      )
      .map((one) => ({
        ...one,
        path: file.fileName,
        line:
          file.getLineAndCharacterOfPosition(one.element.getStart()).line + 1,
      })),
  );
}

/**
 * The value of a constant at the top level of the file that names it.
 *
 * Many controls reach their class list through one of these rather than
 * writing it at the site, and every one of them has a reason the file
 * states: a chosen chip and a resting one are one control in two states.
 *
 * One level only, and no imports followed: a class list that needs two
 * hops to read is a class list nobody can review. So
 * `` `target ${INK_PILL} no-underline` `` writes its `target` at the site,
 * which is what the shared pill constants ask of every site that wears them
 * (`src/ui/form.tsx`).
 */
function constantOf(name: ts.Identifier): ts.Expression | undefined {
  for (const statement of name.getSourceFile().statements) {
    for (const [declared, node] of declaredBy(statement)) {
      if (declared === name.text && ts.isVariableDeclaration(node)) {
        return node.initializer;
      }
    }
  }
  return undefined;
}

/**
 * The classes that make a hit area 44 tall: `target` grows the box,
 * `target-seam` and `target-line` reach past it (`src/ui/a11y.css`), and
 * `min-h-target` is the token itself, on a row that fills its width.
 */
const PADS = new Set(["target", "target-seam", "target-line", "min-h-target"]);

function hasTarget(text: string): boolean {
  return text.split(/\s+/u).some((word) => PADS.has(word));
}

/**
 * Whether a class list has a target in it whichever way its conditions
 * fall: a chip that wears it chosen and not resting is a small target half
 * the time.
 */
function isPadded(written: ts.Expression, isConstant = false): boolean {
  const value = unwrapped(written);
  const isAlso = (part: ts.Expression): boolean => isPadded(part, isConstant);
  if (ts.isStringLiteralLike(value)) return hasTarget(value.text);
  if (ts.isTemplateExpression(value)) {
    const { head, templateSpans: spans } = value;
    const texts = [head.text, ...spans.map(({ literal }) => literal.text)];
    // A word that touches a hole is only part of a class: `target${x}`.
    return (
      hasTarget(texts.join("$")) ||
      spans.some(({ expression }, at) => {
        const before = `${at === 0 ? " " : ""}${texts[at] ?? ""}`;
        const after = `${texts[at + 1] ?? ""}${at === spans.length - 1 ? " " : ""}`;
        return /\s$/u.test(before) && /^\s/u.test(after) && isAlso(expression);
      })
    );
  }
  if (ts.isConditionalExpression(value)) {
    return isAlso(value.whenTrue) && isAlso(value.whenFalse);
  }
  // A table of class lists, whichever row it is read at. A row may name a
  // constant: two rows can be one look.
  if (ts.isObjectLiteralExpression(value)) {
    return (
      value.properties.length > 0 &&
      value.properties.every(
        (row) => ts.isPropertyAssignment(row) && isPadded(row.initializer),
      )
    );
  }
  const named = ts.isElementAccessExpression(value) ? value.expression : value;
  if (isConstant || !ts.isIdentifier(named)) return false;
  const constant = constantOf(named);
  return constant !== undefined && isPadded(constant, true);
}

/**
Whether an element claims WCAG 2.5.8's exception for a link in a sentence.
*/
function isInline(element: Element): boolean {
  const claim = attributeOf(element, "data-target");
  return (
    claim !== undefined &&
    ts.isStringLiteralLike(claim) &&
    claim.text === "inline"
  );
}

/**
 * The targets with neither answer, and both are a decision somebody wrote
 * down: `target` pads it to 44, `data-target="inline"` claims the inline
 * exception. There is no third answer, so a new control cannot arrive
 * without one of them.
 */
function smallIn(targets: readonly Target[]): string[] {
  return targets
    .filter(({ element }) => {
      const classes = attributeOf(element, "className");
      return (
        !isInline(element) && (classes === undefined || !isPadded(classes))
      );
    })
    .map(({ path, line, tag }) => `${path}:${String(line)} <${tag}>`);
}

const TREE = appTree();
const targets = targetsIn(TREE);

function smallOf(markup: string, rest: string): string[] {
  return smallIn(
    targetsIn(
      new SourceTree({
        "src/ui/a.tsx": `import { Link as Way } from "@tanstack/react-router";
          ${rest}
          export const A = () => ${markup};`,
      }),
    ),
  ).map((small) => small.replace(/^\S+ /u, ""));
}

describe("03 · every tappable thing has a 44×44 hit area", () => {
  it("found the targets, so nothing below is vacuous", () => {
    expect(targets.length).toBeGreaterThan(250);
    const paths = new Set(targets.map(({ path }) => path));
    expect(paths.size).toBeGreaterThan(80);
    expect(paths).toContain("src/ui/form.tsx");
    expect(paths).toContain("src/routes/runs/new.tsx");
  });

  it("pads each, or claims the inline exception", () => {
    expect(smallIn(targets)).toEqual([]);
  });

  it.each([
    ["a class at the site", '<button className="flex target" />'],
    ["one in each state", '<a className={x ? "target b" : "target"} />'],
    ["one beside what changes", "<a className={`target ${x ? y : z}`} />"],
    ["a constant", "<Way className={PILL} />", 'const PILL = "target";'],
    [
      "a table",
      "<a className={ROW[x]} />",
      'const ROW = { a: "target", b: "b target" };',
    ],
    [
      "a table whose rows name one",
      "<a className={ROW[x]} />",
      'const PILL = "target"; const ROW = { a: PILL };',
    ],
    ["a hit area past its box", '<a className="target-line" />'],
    ["a claim to be inline", '<a data-target="inline" />'],
    ["a caption", '<label htmlFor="x">Distance</label>'],
  ])("passes %s", (_name, markup, rest = "") => {
    expect(smallOf(markup, rest)).toEqual([]);
  });

  it.each([
    ["nothing", "<button />", "<button>"],
    ["a like name", '<a className="target-x" />', "<a>"],
    ["a target in a comment", "<a /* target */ />", "<a>"],
    [
      "the event's target",
      "<button onClick={(e) => go(e.target)} />",
      "<button>",
    ],
    ["one state of two", '<a className={x ? "target" : "b"} />', "<a>"],
    [
      "one that may not be there",
      '<a className={`a ${x && "target"}`} />',
      "<a>",
    ],
    [
      "a table with a row without it",
      "<a className={ROW[x]} />",
      "<a>",
      'const ROW = { a: "target", b: "b" };',
    ],
    [
      "a table with no rows",
      "<a className={ROW[x]} />",
      "<a>",
      "const ROW = {};",
    ],
    ["one glued to what changes", "<a className={`target${x}`} />", "<a>"],
    ["one glued on after it", "<a className={`a ${x}target`} />", "<a>"],
    ["one glued on in a hole", '<a className={`a-${"target"}`} />', "<a>"],
    ["a link by another name", "<Way />", "<Link>"],
    [
      "a constant without it",
      "<summary className={ROW} />",
      "<summary>",
      'const ROW = "flex";',
    ],
    [
      "a constant of a constant",
      "<a className={B} />",
      "<a>",
      'const A = "target"; const B = A;',
    ],
    ["another claim", '<a data-target="block" />', "<a>"],
    [
      "a label round its control",
      '<label htmlFor="x"><input id="x" /></label>',
      "<label>",
    ],
    ["a label round what it is handed", "<label>{children}</label>", "<label>"],
  ])("refuses %s", (_name, markup, small, rest = "") => {
    expect(smallOf(markup, rest)).toEqual([small]);
  });

  it("keeps the inline exception to links inside running text", () => {
    // Design's round-13 ruling on rule 03: "standalone targets only; a link
    // set in a sentence takes WCAG 2.5.8's inline exception and does not
    // grow the line." A `<button>` is never that — it is a control with a
    // box, wherever it sits — so the exception is for anchors only, and a
    // short list of them.
    const exempt = targets.filter(({ element }) => isInline(element));
    expect(
      exempt.map(({ path }) => path).toSorted((a, b) => a.localeCompare(b)),
    ).toEqual([
      // Au5's one (round 26 #20): "Have a code after all? Create an
      // account" on the receipt. The way back to Au2 is a standalone back
      // link with a full target since round 28 #9.
      "src/modules/account/access/components/RequestAccess.tsx",
      // The read-only account's hint, "Accept the Terms to change this.
      // Accept" (round 30 #4a), once per row.
      "src/modules/account/terms/components/AccountWhileBehind.tsx",
      // /how-it-works (#523): a link inside an answer's sentence (the
      // Strava agreement, the privacy policy), and "Have an account? Log
      // in" under the closing pill, as Landing's cross-link.
      "src/modules/account/terms/components/HowItWorksPage.tsx",
      "src/modules/account/terms/components/HowItWorksPage.tsx",
      // A link inside a legal text's sentence (ACC-13).
      "src/modules/account/terms/components/LegalPage.tsx",
      // The terms prompt's escape line, "…or go to your account to export
      // or delete it." (ACC-6; round 30 #4). Its Log out is a button, so it
      // keeps a full target, and "Read the Terms" has a line of its own.
      "src/modules/account/terms/components/TermsPrompt.tsx",
      // Au4's three foot lines: "Wrong address? Start over", "Continue
      // without confirming? Log in", "You're logged in. Go to dialed.run ›" (round 26 #11).
      "src/modules/account/verification/components/CheckEmail.tsx",
      "src/modules/account/verification/components/CheckEmail.tsx",
      "src/modules/account/verification/components/CheckEmail.tsx",
      // API tokens' behind-the-terms hint, round 30 #4a's line as the
      // read-only account's: "Accept the Terms to change this. Accept".
      "src/modules/auth/api-tokens/components/ApiTokens.tsx",
      "src/modules/auth/components/auth-page.tsx",
      // Au2's "No code? Request access" (round 26 #20).
      "src/modules/auth/components/auth-page.tsx",
      // Au2's "By creating an account you agree to the Terms and have
      // read the Privacy policy." (ACC-6, ACC-13; round 27 #12).
      "src/modules/auth/components/auth-page.tsx",
      "src/modules/auth/components/auth-page.tsx",
      // "Remembered it? Log in" (ACC-4).
      "src/modules/auth/components/ForgotPassword.tsx",
      // The landing's "Have a code? Create an account" (Round 55 · 175,
      // 176's cross-link wording).
      "src/modules/auth/components/Landing.tsx",
      // The reset's done screen (design 346): "…Revoke any you don’t recognize
      // in Settings › Account › API tokens." in its sentence.
      "src/modules/auth/components/ResetPassword.tsx",
      // The signed-out 404's "No account? Request access", on the phone
      // (Round 55 · 174).
      "src/modules/auth/components/SystemState.tsx",
      // The closet's "Nothing in your closet matches these filters. Clear
      // filters" (round 46 #109d).
      "src/modules/closet/components/ClosetGrid.tsx",
      // "Change emails in Settings › Notifications." and "All notification
      // settings › (asks you to log in)" (round 26 #19).
      "src/modules/email/components/UnsubscribeLanding.tsx",
      "src/modules/email/components/UnsubscribeLanding.tsx",
      // "Not now — leave it for later." (Product Screens A2).
      "src/modules/feed/attach/components/AttachKit.tsx",
      // The public pages' invite, "Have a code? Create an account" (Round
      // 55 · 176).
      "src/modules/feed/public-web/components/PublicFrame.tsx",
      // "…these free services can help stop it spreading: StopNCII.org if
      // the person in it was 18 or over…, Take It Down if they were under
      // 18." (D-147, round 41 #85): one anchor, rendered for each service
      // in the sentence.
      "src/modules/safety/components/ElsewhereHelp.tsx",
      // W1's way out, "Rather not use your account? Report it without
      // signing in" (round 37 #58k).
      "src/modules/safety/reports/components/ReportSheet.tsx",
      // The ban band's "Or write to desk@dialed.run.", whose address is a
      // mailto link (round 38 #62a).
      "src/modules/safety/runners/components/AccountClosed.tsx",
      // "Emails go to {address}. Change email" (round 26 #19).
      "src/routes/account/$section.tsx",
      "src/routes/runs/new.tsx",
      "src/ui/ProductLink.tsx",
      "src/ui/WeatherAttribution.tsx",
    ]);
    for (const { tag } of exempt) expect(tag).not.toBe("button");
  });
});

/**
 * The list of tokens takes the focus once a token is revoked and its row is
 * gone. Its `outline-none` removes nothing: the ring's rule is unlayered and
 * beats a utility (`src/ui/a11y.css`), so the runner still sees one.
 */
const RING_KEPT_BY_THE_STYLESHEET = new Set([
  "src/modules/auth/api-tokens/components/ApiTokens.tsx",
]);

function ringsRemovedIn(tree: SourceTree): string[] {
  return tree
    .naming("outline-none")
    .filter((file) =>
      wordsIn(file).some((words) => words.includes("outline-none")),
    )
    .map(({ fileName }) => fileName);
}

function ringsRemovedBy(code: string): number {
  return ringsRemovedIn(new SourceTree({ "src/ui/a.tsx": code })).length;
}

describe("06 · the focus ring is never removed", () => {
  it("has no new `outline-none` anywhere in src", () => {
    // The utility is what "never removed" looks like when it goes wrong,
    // and it went wrong five times: `TextField` and `ManualRunForm`'s four
    // hand-built fields each said "no ring" with nothing saying where the
    // ring had gone. `field-box` moves it to the box instead, in one
    // declaration block that cannot be half-applied.
    expect(TREE.paths).toContain("src/ui/form.tsx");
    expect(new Set(ringsRemovedIn(TREE))).toEqual(RING_KEPT_BY_THE_STYLESHEET);
  });

  it("would notice one, and not a comment about one", () => {
    expect(ringsRemovedBy('const a = "w-full outline-none";')).toBe(1);
    expect(ringsRemovedBy("const a = `focus:outline-none ${b}`;")).toBe(1);
    expect(ringsRemovedBy("// outline-none is gone")).toBe(0);
  });
});
