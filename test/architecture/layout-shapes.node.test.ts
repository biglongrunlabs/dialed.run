/**
 * Six shapes of markup a screen gets wrong without any test seeing it
 * (#1587, and axe's three from #1590). Each is a fact about the source:
 * happy-dom lays nothing out, and a browser spec sees only the states it
 * ends on. `jsx-tree.ts` says where each element is drawn, so a row's
 * layout counts though another component writes it.
 *
 * 1. **A target in a line of text.** `target` is 44 tall, so a control with
 *    no box of its own makes its line that tall. It gives the height back:
 *    `-my-3 py-3` (R55·180). A link in a sentence can take
 *    `data-target="inline"` instead (`targets-and-focus.node.test.ts`). A line
 *    is an element with words of its own beside the control, or a row set
 *    on a baseline. Opt-out: `line-target`.
 * 2. **A state nothing draws.** What `aria-current`, `aria-selected` or
 *    `aria-pressed` reads is also read by a class or by what is drawn
 *    inside, or an `aria-*:` variant draws it.
 * 3. **A size on an inline element.** A width, a height or `target` does
 *    nothing on a `span` or a link outside a flex or grid row, unless a
 *    display class gives it a box.
 * 4. **An id drawn twice.** An `id` or `htmlFor` in a list's row comes from
 *    the row or from `useId()`, not from the code. An id outside a list is
 *    let through: a page's one heading or form has one.
 * 5. **A paragraph drawn as a heading**, axe's `p-as-heading`: words
 *    written in a `p` at `text-display` or `text-title`. A value there (a
 *    run's distance) is no heading, and is let through.
 * 6. **A scroller no keyboard reaches**, by axe's
 *    `scrollable-region-focusable`: it takes focus itself (`ScrollRegion`),
 *    or always holds a control that does. Opt-out: `bare-scroller`.
 *
 * An opt-out is the line before the element: `<name> -- <why, 20+
 * characters>`. One before nothing the scan reports is reported itself.
 *
 * In the `node` project because it builds a TypeScript program from disk.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { markerLines, MIN_REASON, optOutAbove } from "../../eslint/opt-out";
import {
  appTree,
  attributeOf,
  eachNode,
  type Element,
  isElement,
  isIntrinsic,
  type JsxTree,
  probeTree,
  tagOf,
} from "./jsx-tree";

const LINE_MARKER = "line-target";
const SCROLL_MARKER = "bare-scroller";

/**
A class less its variants: `wide:flex` is `flex`.
*/
function bare(word: string): string {
  return word.slice(word.lastIndexOf(":") + 1);
}

function hasWord(words: readonly string[], shape: RegExp): boolean {
  return words.some((word) => shape.test(word));
}

const ROW = /^(?:inline-)?(?:flex|grid)$/u;
const CONTROLS = new Set([
  "a",
  "button",
  "input",
  "Link",
  "select",
  "summary",
  "textarea",
]);

function isControl(element: Element): boolean {
  return CONTROLS.has(tagOf(element));
}

/**
A control's own box, or the margin that gives its height back.
*/
const OWN_BOX = [
  /^(?:border(?!-none)|bg-(?!transparent))/u,
  /^(?:rounded|size|w|h|-my)-/u,
  /^px-[1-9]/u,
];

/**
Whether words are written in an element, beside what else it holds.
*/
function hasWords(element: Element): boolean {
  return (
    ts.isJsxElement(element) &&
    element.children.some(
      (child) => ts.isJsxText(child) && child.text.trim() !== "",
    )
  );
}

function isGrowingItsLine(tree: JsxTree, element: Element): boolean {
  const words = tree.classesOf(element);
  if (
    !isControl(element) ||
    !words.includes("target") ||
    OWN_BOX.some((shape) => hasWord(words, shape))
  ) {
    return false;
  }
  return tree.parentsOf(element).some((parent) => {
    const row = tree.classesOf(parent);
    return (
      row.includes("items-baseline") || (!hasWord(row, ROW) && hasWords(parent))
    );
  });
}

const STATES = ["aria-current", "aria-selected", "aria-pressed"] as const;

/**
The conditions a state's value turns on, as the code writes them.
*/
function conditionsOf(value: ts.Expression): string[] {
  const found: string[] = [];
  const left = [value];
  for (let at = left.pop(); at !== undefined; at = left.pop()) {
    if (ts.isConditionalExpression(at)) left.push(at.condition);
    else if (ts.isParenthesizedExpression(at)) left.push(at.expression);
    else if (ts.isPrefixUnaryExpression(at)) left.push(at.operand);
    else if (ts.isBinaryExpression(at) && isAndOr(at)) {
      left.push(at.left, at.right);
    } else if (!ts.isStringLiteralLike(at)) found.push(at.getText());
  }
  return found;
}

function isAndOr({ operatorToken: { kind } }: ts.BinaryExpression): boolean {
  return (
    kind === ts.SyntaxKind.AmpersandAmpersandToken ||
    kind === ts.SyntaxKind.BarBarToken
  );
}

/**
Whether what `node` reads, inside `element`, changes what is drawn.
*/
function isDrawing(node: ts.Node, element: Element): boolean {
  const attribute = ts.findAncestor(
    node,
    (at) => at === element || ts.isJsxAttribute(at),
  );
  if (
    attribute === undefined ||
    !ts.isJsxAttribute(attribute) ||
    ["className", "style"].includes(attribute.name.getText())
  ) {
    return true;
  }
  const owner = ts.findAncestor(attribute, isElement);
  return owner !== undefined && owner !== element && !isIntrinsic(owner);
}

function isHidingItsState(tree: JsxTree, element: Element): boolean {
  return STATES.some((state) => {
    const value = attributeOf(element, state);
    if (value === undefined) return false;
    const conditions = conditionsOf(value);
    let isDrawn =
      conditions.length === 0 ||
      tree
        .classesOf(element)
        .some((word) => word.includes(state) && word.includes(":"));
    eachNode(element, (node) => {
      isDrawn ||=
        conditions.includes(node.getText()) && isDrawing(node, element);
    });
    return !isDrawn;
  });
}

const INLINE = new Set([
  "a",
  "abbr",
  "b",
  "cite",
  "code",
  "em",
  "i",
  "label",
  "Link",
  "small",
  "span",
  "strong",
  "time",
]);

const SIZE =
  /^(?:(?:min-|max-)?[hw]-\S+|size-\S+|truncate|overflow-\S+|target)$/u;

/**
What makes an inline element a box, or pads it to a size without one.
*/
const BOXED =
  /^(?:(?:inline-)?(?:block|flex|grid|table)|hidden|contents|sr-only|absolute|fixed|float-\S+|py?-[1-9]\S*)$/u;

function isDroppingItsSize(tree: JsxTree, element: Element): boolean {
  const roots = INLINE.has(tagOf(element)) ? [element] : tree.rootsOf(element);
  // A size a component is handed is asked about where it is written.
  const sizes = tree.classesOf(element, false).map((word) => bare(word));
  const words = [
    ...tree.classesOf(element),
    ...roots.flatMap((root) => tree.classesOf(root, false)),
  ];
  return (
    roots.some((root) => INLINE.has(tagOf(root))) &&
    hasWord(sizes, SIZE) &&
    !hasWord(words, BOXED) &&
    tree
      .parentsOf(element)
      .some((parent) => !hasWord(tree.classesOf(parent), ROW))
  );
}

function isRepeatingItsId(tree: JsxTree, element: Element): boolean {
  return ["id", "htmlFor"].some((name) => {
    const value = attributeOf(element, name);
    return (
      value !== undefined &&
      isIntrinsic(element) &&
      tree.repeats(element, value)
    );
  });
}

function isHeadingParagraph(tree: JsxTree, element: Element): boolean {
  return (
    tagOf(element) === "p" &&
    hasWords(element) &&
    tree
      .classesOf(element)
      .some((word) => ["text-display", "text-title"].includes(bare(word)))
  );
}

function isBareScroller(tree: JsxTree, element: Element): boolean {
  return (
    isIntrinsic(element) &&
    // The browser moves focus into an open dialog.
    tagOf(element) !== "dialog" &&
    attributeOf(element, "tabIndex") === undefined &&
    tree
      .classesOf(element)
      .some((word) =>
        /^overflow-(?:[xy]-)?(?:auto|scroll)$/u.test(bare(word)),
      ) &&
    !tree.isAlwaysDrawing(element, isControl)
  );
}

type Shape = (tree: JsxTree, element: Element) => boolean;

/**
Every element of a shape that no opt-out covers.
*/
function hits(tree: JsxTree, isShape: Shape, marker?: string): string[] {
  const found = tree.elements.filter((element) => isShape(tree, element));
  if (marker === undefined) return found.map((element) => tree.site(element));
  const used = new Set<string>();
  const problems: string[] = [];
  for (const element of found) {
    const optOut = optOutAbove(marker, element);
    if (optOut === undefined || optOut.reason.length < MIN_REASON) {
      problems.push(tree.site(element));
    }
    if (optOut !== undefined) {
      used.add(`${optOut.sourceFile.fileName}:${String(optOut.line)}`);
    }
  }
  for (const source of tree.sources) {
    for (const line of markerLines(marker, source)) {
      if (!used.has(`${source.fileName}:${String(line)}`)) {
        problems.push(`${marker} before nothing, line ${String(line + 1)}`);
      }
    }
  }
  return problems;
}

/**
The lines of one probe file a shape is found on.
*/
function linesIn(
  isShape: Shape,
  code: readonly string[],
  marker?: string,
): string[] {
  return hits(
    probeTree({ "src/ui/Probe.tsx": code.join("\n") }),
    isShape,
    marker,
  ).map((site) => site.replace("src/ui/Probe.tsx:", ""));
}

describe("#1587 · shapes of markup no other test sees", () => {
  // A TypeScript program over the whole app: about 15 s on an idle machine.
  it("finds none of the six in the app", { timeout: 120_000 }, () => {
    const tree = appTree();
    // It read the app and followed a component to its row, so the empty
    // lists below are not vacuous.
    expect(tree.elements.length).toBeGreaterThan(2000);
    expect(
      tree.elements.filter((element) => tree.parentsOf(element).length > 0)
        .length,
    ).toBeGreaterThan(1500);
    expect({
      targetInALine: hits(tree, isGrowingItsLine, LINE_MARKER),
      stateNotDrawn: hits(tree, isHidingItsState),
      sizeOnInline: hits(tree, isDroppingItsSize),
      idInEveryRow: hits(tree, isRepeatingItsId),
      paragraphAsHeading: hits(tree, isHeadingParagraph),
      bareScroller: hits(tree, isBareScroller, SCROLL_MARKER),
    }).toStrictEqual({
      targetInALine: [],
      stateNotDrawn: [],
      sizeOnInline: [],
      idInEveryRow: [],
      paragraphAsHeading: [],
      bareScroller: [],
    });
  });
});

describe("1 · a target in a line of text", () => {
  it("is found in a sentence, and in a baseline row another file draws", () => {
    expect(
      linesIn(isGrowingItsLine, [
        'const LOOK = "target underline";',
        "export const A = () => <p>Or <button className={LOOK}>log out</button></p>;",
        "const Row = ({ children }: { children: unknown }) =>",
        '  <div className="flex items-baseline">{children}</div>;',
        'export const B = () => <Row><a className="target">Undo</a></Row>;',
      ]),
    ).toStrictEqual(["2", "5"]);
  });

  it("passes one that gives its height back, has a box, or stands alone", () => {
    expect(
      linesIn(isGrowingItsLine, [
        'export const A = () => <p>Or <button className="target -my-3 py-3">go</button></p>;',
        'export const B = () => <p>Or <a className="target border px-4">go</a></p>;',
        'export const C = () => <p><a className="target">go</a></p>;',
      ]),
    ).toStrictEqual([]);
  });

  it("takes an opt-out with a reason, and reports an idle one", () => {
    const sentence = "export const A = () => (<p>Or{' '}";
    expect(
      linesIn(
        isGrowingItsLine,
        [
          sentence,
          "  {/* line-target -- the row beside it is 44 tall as well */}",
          '  <a className="target">go</a></p>);',
          "// line-target -- nothing under this line is a target",
          "export const B = 1;",
        ],
        LINE_MARKER,
      ),
    ).toStrictEqual(["line-target before nothing, line 4"]);
    expect(
      linesIn(
        isGrowingItsLine,
        [
          sentence,
          "  {/* line-target -- short */}",
          '  <a className="target">go</a></p>);',
        ],
        LINE_MARKER,
      ),
    ).toStrictEqual(["3"]);
  });
});

describe("2 · a state nothing draws", () => {
  it("is found, and passes by class, by variant or by what is inside", () => {
    expect(
      linesIn(isHidingItsState, [
        "type P = { on: boolean; tab: string; value: string };",
        'export const A = ({ on }: P) => <button aria-pressed={on} className="p-1">x</button>;',
        "export const B = ({ tab, value }: P) => <button aria-pressed={tab === value} title={value}>{value}</button>;",
        'export const C = ({ on }: P) => <button aria-pressed={on} className={on ? "a" : "b"} />;',
        'export const D = ({ on }: P) => <button aria-pressed={on} className="aria-pressed:bg-ink" />;',
        'export const E = ({ on }: P) => <a aria-current={on ? "page" : undefined}><i className={on ? "a" : "b"} /></a>;',
        'export const F = () => <a aria-current="page">x</a>;',
      ]),
    ).toStrictEqual(["2", "3"]);
  });
});

describe("3 · a size on an inline element", () => {
  it("is found on a tag and through a component, outside a row", () => {
    expect(
      linesIn(isDroppingItsSize, [
        "const Mono = ({ className }: { className?: string }) => <span className={className} />;",
        'export const A = () => <p><span className="w-4" /></p>;',
        'export const B = () => <p><Mono className="wide:h-4" /></p>;',
        'export const C = () => <p className="flex"><span className="w-4" /><Mono className="h-4" /></p>;',
        'export const D = () => <p><span className="block w-4" /><a className="target -my-3 py-3" /></p>;',
      ]),
    ).toStrictEqual(["2", "3"]);
  });
});

describe("4 · an id drawn twice", () => {
  it("is found in a row, and through the component a row draws", () => {
    expect(
      linesIn(isRepeatingItsId, [
        'import { useId } from "react";',
        "const Field = ({ name }: { name: string }) => <input id={name} />;",
        "const Own = () => { const id = useId(); return <input id={id} />; };",
        'const Row = () => <li><Field name="reason" /><Own /></li>;',
        "export const A = ({ rows }: { rows: string[] }) => <ul>{rows.map((row) => <Row key={row} />)}</ul>;",
        "export const B = ({ rows }: { rows: string[] }) => <ul>{rows.map((row) => <li id={row} />)}</ul>;",
        'export const C = () => <h1 id="title">x</h1>;',
      ]),
    ).toStrictEqual(["2"]);
  });
});

describe("5 · a paragraph drawn as a heading", () => {
  it("is found when its words are written there, not for a value", () => {
    expect(
      linesIn(isHeadingParagraph, [
        'export const A = () => <p className="font-display text-title">Quiet</p>;',
        'export const B = () => <p className="wide:text-display">Quiet</p>;',
        'export const C = ({ far }: { far: string }) => <p className="text-display">{far}</p>;',
        'export const D = () => <h2 className="text-title">Quiet</h2>;',
      ]),
    ).toStrictEqual(["1", "2"]);
  });
});

describe("6 · a scroller no keyboard reaches", () => {
  it("is found unless it takes focus or always holds a control", () => {
    expect(
      linesIn(isBareScroller, [
        "type P = { rows: string[]; on: boolean };",
        'const Tile = ({ on }: P) => on ? <button>x</button> : <a href="/">x</a>;',
        'export const A = () => <div className="overflow-x-auto"><img alt="" /></div>;',
        'export const B = ({ on }: P) => <div className="desk:overflow-y-auto">{on ? <a href="/">x</a> : "x"}</div>;',
        'export const C = (props: P) => <div className="overflow-x-auto">{props.rows.map(() => <Tile {...props} />)}</div>;',
        'export const D = () => <div className="overflow-x-auto" tabIndex={0} />;',
      ]),
    ).toStrictEqual(["3", "4"]);
  });
});
