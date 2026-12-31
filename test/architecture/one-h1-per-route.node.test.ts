import { describe, expect, it } from "vitest";

import { Drawing } from "./drawing";
import { EXCLUSIVE, headingsAt } from "./headings";
import { screensDrawnIn } from "./routes";
import { appTree, SourceTree } from "./source-tree";

/**
 * Rule 04 · **one `<h1>` per screen**, on every route.
 *
 * *"A screen with no heading is a bug"* — and two of them are: a screen
 * with none announces nothing when a reader jumps by heading, and a screen
 * with two makes "the heading" ambiguous for the whole page.
 *
 * Two spellings are in use and both are correct — `<Page title>`, which
 * renders the `h1` itself, and a hand-written `<h1>` in a component the
 * route renders.
 *
 * It asks each screen twice, for the most and the least it can draw, so a
 * screen that has its heading in one state and none in another is caught.
 * `one-h1-per-component.node.test.ts` asks the first half of every
 * component, whether a route draws it yet or not.
 */
function wrongIn(tree: SourceTree): string[] {
  const most = new Drawing(tree, { read: headingsAt, way: "most" });
  const least = new Drawing(tree, { read: headingsAt, way: "least" });
  return screensDrawnIn(tree)
    .filter(({ file, name }) => !EXCLUSIVE.has(`${file.fileName}#${name}`))
    .flatMap((screen) => {
      const each = [least.by(screen).length, most.by(screen).length];
      return each.every((count) => count === 1)
        ? []
        : `${screen.file.fileName}: ${each.join(" to ")} headings`;
    });
}

const TREE = appTree();

function wrongFor(component: string, rest = ""): string[] {
  return wrongIn(
    new SourceTree({
      "src/routes/a.tsx": `import { createFileRoute } from "@tanstack/react-router";
        import { Head as Heading } from "../modules/x";
        import { Page } from "../ui";
        export const Route = createFileRoute("/a")({ component: ${component} });
        ${rest}`,
      "src/modules/x/index.ts": 'export { Head } from "./components/Head";',
      "src/modules/x/components/Head.tsx":
        "export function Head() { return <h1>x</h1>; }",
      "src/ui/index.ts": 'export { Page } from "./Page";',
      "src/ui/Page.tsx":
        "export function Page({ title }) { return <main>{title && <h1>{title}</h1>}</main>; }",
    }),
  );
}

describe("04 · one h1 per screen", () => {
  it("finds the screens, so nothing below is vacuous", () => {
    const screens = screensDrawnIn(TREE).map(({ file }) => file.fileName);
    expect(screens.length).toBeGreaterThan(55);
    // `/desk` renders an `<Outlet>` around its pages and no heading; each
    // page under it is still a screen with its own.
    expect(screens).not.toContain("src/routes/desk/route.tsx");
    expect(screens).toContain("src/routes/desk/index.tsx");
    expect(screens).toContain("src/routes/desk/codes.tsx");
  });

  it("draws exactly one heading on each, in every state", () => {
    expect(wrongIn(TREE)).toEqual([]);
  });

  it.each([
    ["an h1 of its own", "() => <h1>a</h1>"],
    ["a titled Page", '() => <Page title="a" />'],
    ["another component's, through a barrel", "() => <Heading />"],
    ["a Page with no title round one", "() => <Page><Heading /></Page>"],
    ["one or the other", '() => (x ? <Heading /> : <Page title="b" />)'],
    [
      "one, or another without it",
      "() => given ?? <Heading />",
      "const given = <h1>a</h1>;",
    ],
    [
      "one held in a variable",
      "Here",
      "function Here() { const main = <Heading />; if (x) return <h1>a</h1>; return main; }",
    ],
    [
      "one held twice over",
      "Here",
      "function Here() { const top = <Heading />; const all = { top }; return <main>{all.top}</main>; }",
    ],
    [
      "a tag its type says is no h1",
      "Here",
      'function Here() { return <><h1>a</h1><Part level="h2" /></>; } function Part({ level }: { level: "h2" | "h3" }) { const Tag = level; return <Tag>b</Tag>; }',
    ],
    [
      "a tag of two that are no h1",
      "Here",
      'function Here() { const Tag = x ? "h2" : "h3"; return <><h1>a</h1><Tag>b</Tag></>; }',
    ],
    [
      "a component a prop hands in",
      "Here",
      "function Here() { return <><h1>a</h1><Part bell={Bell} /></>; } function Part({ bell }: { bell: ComponentType }) { const Top = bell; return <Top />; } function Bell() { return <b />; }",
    ],
    [
      "a component of its own",
      "Here",
      "function Here() { const Top = () => <Heading />; return <main><Top /></main>; }",
    ],
  ])("passes %s", (_name, component, rest = "") => {
    expect(wrongFor(component, rest)).toEqual([]);
  });

  it.each([
    ["none", "() => <main />", "0 to 0"],
    ["a Page with no title", '() => <Page width="narrow" />', "0 to 0"],
    ["two", "() => <main><h1>a</h1><h1>b</h1></main>", "2 to 2"],
    ["its own and another's", "() => <><h1>a</h1><Heading /></>", "2 to 2"],
    ["the same component twice", "() => <><Heading /><Heading /></>", "2 to 2"],
    ["one in some states", "() => <>{x && <Heading />}</>", "0 to 1"],
    [
      "a heading in a comment",
      "() => <main>{/* <h1>a</h1> */}</main>",
      "0 to 0",
    ],
    [
      "one held in a variable a state never draws",
      "Here",
      "0 to 1",
      "function Here() { const main = <Heading />; if (x) return <div />; return main; }",
    ],
    [
      "one held in a variable and drawn twice",
      "Here",
      "2 to 2",
      "function Here() { const top = <Heading />; return <>{top}{top}</>; }",
    ],
    [
      "one a function of its own draws twice",
      "Here",
      "2 to 2",
      "function Here() { function top() { return <h1>a</h1>; } return <>{top()}{top()}</>; }",
    ],
    [
      "a second in a constant a call built",
      "Here",
      "2 to 2",
      "const TOP = wrap(<h1>b</h1>); function Here() { return <>{TOP}<h1>a</h1></>; }",
    ],
    [
      "a second in a component a call built",
      "Here",
      "2 to 2",
      "const Top = memo(() => <h1>b</h1>); function Here() { return <><Top /><h1>a</h1></>; }",
    ],
    [
      "a second by another name",
      "Here",
      "2 to 2",
      "const Top = Heading; function Here() { return <><Top /><h1>a</h1></>; }",
    ],
    [
      "a second in one tag of two",
      "Here",
      "1 to 2",
      "function Here() { const Top = x ? Heading : Other; return <><Top /><h1>a</h1></>; } function Other() { return <p />; }",
    ],
    [
      "a second by its tag's name",
      "Here",
      "2 to 2",
      'function Here() { const Tag = "h1"; return <><Tag>b</Tag><h1>a</h1></>; }',
    ],
    [
      "a second its tag's type allows",
      "Here",
      "1 to 2",
      'function Here() { return <><h1>a</h1><Part level="h1" /></>; } function Part({ level }: { level: "h1" | "h2" }) { const Tag = level; return <Tag>b</Tag>; }',
    ],
    ["a second it calls", "() => <>{Heading()}<h1>a</h1></>", "2 to 2"],
    [
      "a second it hands on",
      "() => <><Slot of={Heading} /><h1>a</h1></>",
      "1 to 2",
    ],
    [
      "one only when nothing else is given",
      "() => given ?? <h1>a</h1>",
      "0 to 1",
    ],
    [
      "one only when nothing else is there",
      "() => given || <h1>a</h1>",
      "0 to 1",
    ],
  ])("refuses %s", (_name, component, count, rest = "") => {
    expect(wrongFor(component, rest)).toEqual([
      `src/routes/a.tsx: ${count} headings`,
    ]);
  });

  it.each([
    "let main = <h1>a</h1>; return main;",
    "let main; main = <h1>a</h1>; return main;",
    "const [main] = [<h1>a</h1>]; return main;",
    "const rows = []; rows.push(<h1>a</h1>); return rows;",
    "const all = { a: <h1>a</h1>, b: <h1>b</h1> }; return Object.values(all);",
    "const { a, b } = { a: <h1>a</h1>, b: <h1>b</h1> }; return <>{a}{b}</>;",
    "const Top = pick(Heading); return <Top />;",
    "const Top = tops[x]; return <Top />;",
    "switch (x) { case 1: const main = <h1>a</h1>; return main; }",
  ])("says it can't follow a heading through %s", (body) => {
    expect(() => wrongFor("Here", `function Here() { ${body} }`)).toThrow(
      /can't follow/u,
    );
  });

  it("reads the component the route names, not the ones beside it", () => {
    const beside = "function Other() { return <h1>b</h1>; }";
    expect(
      wrongFor("Here", `${beside} function Here() { return <main />; }`),
    ).toEqual(["src/routes/a.tsx: 0 to 0 headings"]);
  });
});
