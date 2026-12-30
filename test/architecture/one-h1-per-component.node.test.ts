/**
 * Rule 04 · one `<h1>`, checked from every component (#1364), not only
 * from the routes `one-h1-per-route.node.test.ts` follows. Two components that
 * each write an h1 pass that test until a route mounts both, so a screen
 * still being built, or one a route has yet to render, can carry two.
 *
 * **Per component, and per render.** A file often holds several components
 * that never render together (`SystemState.tsx` has three screens, one h1
 * each), and a component often draws one of two screens (an early return
 * for the root crash, the router's band otherwise). A count per file, or
 * one that adds both arms of a branch, calls either of those two. So this
 * reads each file's code (`drawing.ts`):
 *
 * - A component is a top-level function, or a `const` arrow or function,
 *   with a capital name.
 * - Its headings are its own `<h1>` and `<Page title>`, plus those of
 *   every component it renders, found in its own file, through a relative
 *   import, or through a barrel's re-export.
 * - Where it can draw one thing or another (a ternary, an `if`, two
 *   `return`s, an object of screens to pick from), it holds the largest,
 *   not all of them.
 * - `<Page>` is counted at the call site and not followed, for the reason
 *   the route test gives: it writes its h1 only when given a title.
 *
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { componentNamed } from "./drawing";
import {
  EXCLUSIVE,
  HEADED_BY_ITS_SHEET,
  headingsOf,
  STANDS_IN_FOR_THE_SCREEN,
} from "./headings";
import { appTree, declaredBy, SourceTree } from "./source-tree";

/**
 * Every component of a tree, keyed `path#Name`, with the headings it draws
 * at most at once.
 */
function headingTrees(tree: SourceTree): Map<string, string[]> {
  const headings = headingsOf(tree);
  return new Map(
    tree.naming("<").flatMap((file) =>
      file.statements
        .flatMap((statement) => declaredBy(statement))
        .filter(
          ([name, node]) => /^[A-Z]/u.test(name) && !ts.isExportSpecifier(node),
        )
        .flatMap(([name]) => componentNamed(tree, file, name) ?? [])
        .map((component) => [
          `${file.fileName}#${component.name}`,
          headings.by(component),
        ]),
    ),
  );
}

/**
 * Each component whose tree holds two or more, named, so a failure says
 * which component to open as well as where its headings are written.
 */
function twoOrMore(
  trees: ReadonlyMap<string, string[]>,
): (readonly [string, string[]])[] {
  return [...trees].filter(([, found]) => found.length > 1);
}

function made(files: readonly (readonly [string, string])[]): SourceTree {
  return new SourceTree(Object.fromEntries(files));
}

const TREES = headingTrees(appTree());

describe("04 · one h1 per component tree (#1364)", () => {
  it("finds the components, so the case below is not vacuous", () => {
    expect(TREES.size).toBeGreaterThan(500);
    // And follows them, past an early return, into the screen it draws.
    expect(
      TREES.get("src/modules/auth/components/SystemState.tsx#RouteFailed"),
    ).toHaveLength(1);
  });

  it("finds no component whose tree holds two headings", () => {
    expect(
      twoOrMore(TREES).filter(([key]) => !EXCLUSIVE.has(key)),
    ).toStrictEqual([]);
  });

  it("keeps only exceptions that are still two", () => {
    for (const key of EXCLUSIVE.keys()) {
      expect(TREES.get(key)).toHaveLength(2);
    }
  });

  it("counts per component, so three screens in one file pass", () => {
    const trees = headingTrees(
      made([
        [
          "src/a.tsx",
          'export function One() { return <h1>a</h1>; }\nexport const Two = () => <Page title="b" />;',
        ],
      ]),
    );
    expect(twoOrMore(trees)).toStrictEqual([]);
    expect(trees.get("src/a.tsx#Two")).toStrictEqual([
      "src/a.tsx Two <Page title>",
    ]);
  });

  it("weighs one branch or the other, not both", () => {
    const trees = headingTrees(
      made([
        [
          "src/a.tsx",
          [
            "function A() { return <h1>a</h1>; }",
            "function B() { return <h1>b</h1>; }",
            "export function Early({ x }) { if (x) return <A />; return <B />; }",
            "export const Either = ({ x }) => (x ? <A /> : <B />);",
            "export function Table({ x }) { const pages = { a: <A />, b: <B /> }; return pages[x]; }",
            "export function Both() { return <main><A /><B /></main>; }",
          ].join("\n"),
        ],
      ]),
    );
    expect(trees.get("src/a.tsx#Early")).toHaveLength(1);
    expect(trees.get("src/a.tsx#Either")).toHaveLength(1);
    expect(trees.get("src/a.tsx#Table")).toHaveLength(1);
    expect(trees.get("src/a.tsx#Both")).toStrictEqual([
      "src/a.tsx A <h1>",
      "src/a.tsx B <h1>",
    ]);
  });

  it("would notice two headings across a file, an import and a barrel", () => {
    const trees = headingTrees(
      made([
        ["src/x/Head.tsx", "export function Head() { return <h1>x</h1>; }"],
        ["src/x/index.ts", 'export { Head as Heading } from "./Head";'],
        [
          "src/y/Screen.tsx",
          'import { Heading } from "../x";\nfunction Own() { return <Page title="y" />; }\nexport function Screen() { return <main><Own /><Heading /><Page /></main>; }',
        ],
      ]),
    );
    expect(trees.get("src/y/Screen.tsx#Screen")).toStrictEqual([
      "src/y/Screen.tsx Own <Page title>",
      "src/x/Head.tsx Head <h1>",
    ]);
  });

  it("does not follow into a pushed page", () => {
    const pushed = [...STANDS_IN_FOR_THE_SCREEN][0] ?? "";
    const trees = headingTrees(
      made([
        [pushed, "export function PushPage() { return <h1>pushed</h1>; }"],
        [
          "src/modules/feed/attach/components/Screen.tsx",
          'import { PushPage } from "./PushPage";\nexport function Screen() { return <><h1>s</h1><PushPage /></>; }',
        ],
      ]),
    );
    expect(
      trees.get("src/modules/feed/attach/components/Screen.tsx#Screen"),
    ).toHaveLength(1);
  });

  it("does not follow into F laid in a sheet (#1106)", () => {
    const inSheet = [...HEADED_BY_ITS_SHEET][0] ?? "";
    const trees = headingTrees(
      made([
        [inSheet, "export function AddPieceInSheet() { return <h1>F</h1>; }"],
        [
          "src/modules/closet/components/Screen.tsx",
          'import { AddPieceInSheet } from "./AddPieceSheet";\nexport function Screen() { return <><h1>s</h1><AddPieceInSheet /></>; }',
        ],
      ]),
    );
    expect(
      trees.get("src/modules/closet/components/Screen.tsx#Screen"),
    ).toHaveLength(1);
  });
});
