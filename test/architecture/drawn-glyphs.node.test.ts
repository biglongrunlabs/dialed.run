/**
 * **A drawn glyph is never read aloud, on any screen** (#1843).
 *
 * `transcripts-heard` fails a transcript that says a "·", "›", "▾" or "✓",
 * but it hears only the screens a browser test ends on. This reads the
 * source instead, with the TypeScript parser. A glyph must sit under
 * `aria-hidden`, or on an element that carries a `said`, wherever it is:
 *
 * - text in JSX, or a string or template that is an element's child;
 * - an `aria-label`, `hint`, `label`, `legend` or `title`;
 * - one of `useFormSubmit`'s `labels`, which the error summary says.
 *
 * A string is followed through a ternary, a `join`, and a `const` of its
 * own file. One built by a function is not, so a helper that returns a
 * dotted line is still for the reader to catch: return its facts and let
 * `Dotted` draw them. `Dotted`, `Dot`, `Spoken` and `PathWords` are how a
 * glyph is drawn and its words said.
 *
 * Emails and share cards are left out: no screen draws them.
 *
 * In the `node` project because it reads the source tree from disk.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { DRAWN_GLYPH } from "./drawn-glyphs";
import { isInstrumented } from "./source-text";

const HEARD_PROPS = new Set(["aria-label", "hint", "label", "legend", "title"]);

const NOT_A_SCREEN = [
  "src/modules/email/EmailLayout.tsx",
  "src/modules/ops/public-web/og/",
];

/**
 * A glyph this scan finds that no reader hears, for a reason it cannot
 * read. Each must still be found, so a stale row fails.
 */
const UNHEARD: Readonly<Record<string, string>> = {
  "src/modules/feed/attach/components/KitPicker.tsx `+ ${label} · ${String(picked)} picked`":
    "the button has an aria-label whenever it draws this, so its content is not its name",
  "src/modules/ops/desk/components/Today.tsx `${jobs} · oldest ${spanLabel(age)}`":
    "GaveUpTally renders it inside aria-hidden, with its words said beside it, whenever there is an age",
};

/**
Every `const` of a file by its name; two of one name are both read.
*/
type Consts = ReadonlyMap<string, readonly ts.Expression[]>;

function constsOf(source: ts.SourceFile): Consts {
  const found = new Map<string, ts.Expression[]>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined
    ) {
      const { text } = node.name;
      found.set(text, [...(found.get(text) ?? []), node.initializer]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
An expression without its parentheses, `as` or `satisfies`.
*/
function bare(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
    ? bare(node.expression)
    : node;
}

/**
The values of an object literal, or of the one property asked for.
*/
function valuesOf(node: ts.Expression, only?: string): ts.Expression[] {
  const object = bare(node);
  return ts.isObjectLiteralExpression(object)
    ? object.properties.flatMap((property) =>
        ts.isPropertyAssignment(property) &&
        (only === undefined || property.name.getText() === only)
          ? [property.initializer]
          : [],
      )
    : [];
}

/**
What an expression may evaluate to, one step in; none for a value itself.
*/
function stepsInto(node: ts.Expression, consts: Consts): ts.Expression[] {
  if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse];
  if (ts.isBinaryExpression(node)) return [node.left, node.right];
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.map((span) => span.expression);
  }
  if (ts.isIdentifier(node)) return [...(consts.get(node.text) ?? [])];
  if (!ts.isPropertyAccessExpression(node)) {
    return ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "join"
      ? [...node.arguments]
      : [];
  }
  return ts.isIdentifier(node.expression)
    ? (consts.get(node.expression.text) ?? []).flatMap((object) =>
        valuesOf(object, node.name.text),
      )
    : [];
}

/**
A string's own words, or a template's between its holes.
*/
function wordsOf(node: ts.Expression): string {
  if (ts.isStringLiteralLike(node)) return node.text;
  return ts.isTemplateExpression(node)
    ? [node.head, ...node.templateSpans.map((span) => span.literal)]
        .map((part) => part.text)
        .join("")
    : "";
}

/**
Every string `start` may be that holds a glyph.
*/
function glyphStrings(start: ts.Expression, consts: Consts): ts.Node[] {
  const seen = new Set<ts.Node>();
  const found: ts.Node[] = [];
  const follow = (expression: ts.Expression): void => {
    const node = bare(expression);
    if (seen.has(node)) return;
    seen.add(node);
    if (DRAWN_GLYPH.test(wordsOf(node))) found.push(node);
    for (const next of stepsInto(node, consts)) follow(next);
  };
  follow(start);
  return found;
}

function attributeOf(
  attributes: ts.JsxAttributes,
  name: string,
): ts.JsxAttribute | undefined {
  return attributes.properties
    .filter((property) => ts.isJsxAttribute(property))
    .find((attribute) => attribute.name.getText() === name);
}

/**
Whether an element says `aria-hidden` for good, not on a condition.
*/
function isHidden(attributes: ts.JsxAttributes): boolean {
  const hidden = attributeOf(attributes, "aria-hidden");
  return (
    hidden !== undefined &&
    ["", '"true"', "{true}"].includes(hidden.initializer?.getText() ?? "")
  );
}

/**
The expression in an attribute, or in `{…}` among an element's children.
*/
function heardExpression(node: ts.Node): ts.Expression | undefined {
  if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) {
    return node.expression;
  }
  if (
    !ts.isJsxAttribute(node) ||
    !HEARD_PROPS.has(node.name.getText()) ||
    attributeOf(node.parent, "said") !== undefined
  ) {
    return undefined;
  }
  const value = node.initializer;
  return value !== undefined && ts.isJsxExpression(value)
    ? value.expression
    : value;
}

/**
The labels a `useFormSubmit` call hands its error summary.
*/
function summaryLabels(node: ts.Node, consts: Consts): ts.Expression[] {
  return ts.isCallExpression(node) &&
    node.expression.getText() === "useFormSubmit"
    ? node.arguments
        .flatMap((options) => valuesOf(options, "labels"))
        .flatMap((labels) => [labels, ...stepsInto(labels, consts)])
        .flatMap((labels) => valuesOf(labels))
    : [];
}

/**
A glyph a reader may hear: its file and text ("path text"), and its line.
*/
interface Heard {
  readonly key: string;
  readonly line: number;
}

function glyphsHeard(file: string, code: string): readonly Heard[] {
  const source = ts.createSourceFile(
    file,
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const consts = constsOf(source);
  const found: Heard[] = [];
  const report = (node: ts.Node): void => {
    const text = node.getText().trim().replaceAll(/\s+/gu, " ");
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    found.push({ key: `${file} ${text}`, line: line + 1 });
  };
  const visit = (node: ts.Node): void => {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    if (
      (ts.isJsxOpeningElement(opening) ||
        ts.isJsxSelfClosingElement(opening)) &&
      isHidden(opening.attributes)
    ) {
      return;
    }
    if (ts.isJsxText(node) && DRAWN_GLYPH.test(node.text)) report(node);
    const heard = heardExpression(node);
    for (const start of [
      ...(heard === undefined ? [] : [heard]),
      ...summaryLabels(node, consts),
    ]) {
      for (const string of glyphStrings(start, consts)) report(string);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const SOURCES = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((file) => path.join("src", file))
  .filter(
    (file) =>
      file.endsWith(".tsx") &&
      NOT_A_SCREEN.every((left) => !file.startsWith(left)),
  )
  .map((file) => [file, readFileSync(file, "utf8")] as const);

function heardIn(jsx: string): string[] {
  return glyphsHeard("a.tsx", jsx).map(({ key }) => key.replace("a.tsx ", ""));
}

describe("a drawn glyph is hidden, or has words said for it", () => {
  const written = SOURCES.filter(([, code]) => !isInstrumented(code));
  const found = written.flatMap(([file, code]) => glyphsHeard(file, code));

  it("on every screen in src", () => {
    expect(
      found
        .filter(({ key }) => !Object.hasOwn(UNHEARD, key))
        .map(({ key, line }) => `line ${String(line)}: ${key}`),
      "draw it with Dotted, Dot, PathWords or Spoken (src/ui)",
    ).toEqual([]);
  });

  it("keeps only exceptions that are still found", () => {
    const files = new Set(written.map(([file]) => file));
    const keys = new Set(found.map(({ key }) => key));
    const stale = Object.keys(UNHEARD).filter(
      (key) => files.has(key.split(" ", 1)[0] ?? "") && !keys.has(key),
    );
    expect(stale).toEqual([]);
    expect(SOURCES.map(([file]) => file)).toEqual(
      expect.arrayContaining(
        Object.keys(UNHEARD).map((key) => key.split(" ", 1)[0]),
      ),
    );
  });
});

describe("the scan, on samples", () => {
  it("finds one in an element's text or its string child", () => {
    expect(heardIn("const a = <p>Sent ✓</p>;")).toEqual(["Sent ✓"]);
    expect(heardIn("const a = <p>{`${b} · ${c}`}</p>;")).toEqual([
      "`${b} · ${c}`",
    ]);
    expect(
      heardIn(
        'const a = <p>{b ? "x" : (c ?? "y ▾")}{d && `${e ? " › " : ""}`}</p>;',
      ),
    ).toEqual(['"y ▾"', '" › "']);
    expect(heardIn('const a = <p>{[b, c].join(" · ")}</p>;')).toEqual([
      '" · "',
    ]);
  });

  it("finds one in a prop that is heard, and no other", () => {
    for (const prop of HEARD_PROPS) {
      expect(heardIn(`const a = <F ${prop}="b · c" />;`)).toEqual(['"b · c"']);
    }
    expect(heardIn('const a = <F shown="b · c" said="b, c" />;')).toEqual([]);
  });

  it("follows a const, its property, and one named twice or by itself", () => {
    expect(heardIn("const b = `${c} · d`; const a = <p>{b}</p>;")).toEqual([
      "`${c} · d`",
    ]);
    expect(
      heardIn(
        'const L = { b: "B › C", d: "D · E" } as const; const a = <F label={L.b} />;',
      ),
    ).toEqual(['"B › C"']);
    expect(
      heardIn(
        'function x() { const b = "1 · 2"; } function y() { const b = b ?? "3"; return <p>{b}</p>; }',
      ),
    ).toEqual(['"1 · 2"']);
  });

  it("finds one in useFormSubmit's labels, in place or in a const", () => {
    expect(
      heardIn('const f = useFormSubmit({ labels: { b: "B · c", d: "D" } });'),
    ).toEqual(['"B · c"']);
    expect(
      heardIn(
        'const L = { b: "B · c" }; const f = useFormSubmit({ labels: L });',
      ),
    ).toEqual(['"B · c"']);
    expect(heardIn('const f = other({ labels: { b: "B · c" } });')).toEqual([]);
  });

  it("passes one that is hidden for good, or has a said beside it", () => {
    expect(
      heardIn(
        'const a = <p><i aria-hidden="true">·</i><i aria-hidden><b>{" · "}</b></i><F aria-hidden={true} label="b · c" /></p>;',
      ),
    ).toEqual([]);
    expect(heardIn('const a = <F title="b · c" said="b, c" />;')).toEqual([]);
    expect(
      heardIn("const a = <p aria-hidden={b ? true : undefined}>·</p>;"),
    ).toEqual(["·"]);
    expect(heardIn('const a = <p aria-hidden="false">·</p>;')).toEqual(["·"]);
  });

  it("ignores a comment, and a string no element draws", () => {
    expect(
      heardIn('// b · c\nconst a = <p>{/* · */}b</p>; const d = "e · f";'),
    ).toEqual([]);
  });
});
