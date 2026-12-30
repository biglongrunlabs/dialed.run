import ts from "typescript";
import { describe, expect, it } from "vitest";

import { patternNames } from "../../scripts/build-on-call/bindings";
import { attributeOf, type Element, tagOf } from "./jsx-tree";
import { elementsIn, heldBy } from "./routes";
import {
  answersOf,
  appTree,
  isNameOf,
  SourceTree,
  takenBy,
} from "./source-tree";

/**
 * **A `<form>` is wired to the form primitives.**
 *
 * `docs/product.md` §Forms & failure: four lanes shipped four answers to
 * "the save failed" before `ui/form.tsx` and `ui/use-form-submit.ts`
 * existed, and a form that hand-rolls submission is a review failure. This
 * is the mechanical half of that: each `<form>` gives its `ref` to
 * `useFormSubmit`'s `formRef`, called in the component that draws it or
 * handed to it as a `FormShell`. It cannot see whether the field markup
 * uses `FormField`/`TextField` — that half stays a review question.
 *
 * A `<form method="get">` is navigation, not a save: it submits search
 * params to a URL, with no server function and no failure band, so it is
 * out of scope.
 */
const HOOK = "useFormSubmit";
const SHELL = "FormShell";

/**
Whether a name is `useFormSubmit` in this file, or a hook of the file's own
that always answers with what it gave.
*/
function isHook(file: ts.SourceFile, called: ts.Expression): boolean {
  const isOurs = ["src/ui", "src/ui/use-form-submit"].some((from) =>
    isNameOf(called, takenBy(file), { from, name: HOOK }),
  );
  if (isOurs || !ts.isIdentifier(called)) return isOurs;
  const own = file.statements.find(
    (statement) =>
      ts.isFunctionDeclaration(statement) &&
      statement.name?.text === called.text,
  );
  if (own === undefined || !ts.isFunctionDeclaration(own)) return false;
  const answers = answersOf(own);
  return answers.length > 0 && answers.every((answer) => isShell(answer));
}

/**
A type the file declares, or undefined.
*/
function typeNamed(name: ts.Identifier): ts.Node | undefined {
  return name
    .getSourceFile()
    .statements.find(
      (statement) =>
        (ts.isInterfaceDeclaration(statement) ||
          ts.isTypeAliasDeclaration(statement)) &&
        statement.name.text === name.text,
    );
}

/**
 * Whether a type says `FormShell`, or what the hook returns, however much
 * of it is picked or added to.
 */
function isShellType(type: ts.Node): boolean {
  return ts.isIdentifier(type)
    ? type.text === SHELL || isHook(type.getSourceFile(), type)
    : ts.forEachChild(type, isShellType) === true;
}

/**
The types some props give `name`, written there or in a type of the file's.
*/
function propTypes(props: ts.Node, name: string): ts.Node[] {
  const types: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertySignature(node)) {
      if (node.name.getText() === name) types.push(node.type ?? node);
      return;
    }
    const named = ts.isIdentifier(node) ? typeNamed(node) : undefined;
    if (named !== undefined && named !== node.parent) {
      types.push(...propTypes(named, name));
    }
    ts.forEachChild(node, visit);
  };
  visit(props);
  return types;
}

/**
Whether a name is a parameter, or one of its props, typed as a form's shell.
*/
function isHandedShell(name: ts.Identifier): boolean {
  let at: ts.Node = name;
  while (!ts.isSourceFile(at)) {
    const given = ts.isFunctionLike(at)
      ? at.parameters.find((one) => patternNames(one.name).includes(name.text))
      : undefined;
    if (given !== undefined) {
      if (given.type === undefined) return false;
      const types = ts.isIdentifier(given.name)
        ? [given.type]
        : propTypes(given.type, name.text);
      return types.length > 0 && types.every((type) => isShellType(type));
    }
    at = at.parent;
  }
  return false;
}

/**
Whether a value is what `useFormSubmit` gave, held or handed on.
*/
function isShell(value: ts.Expression): boolean {
  const held = heldBy(value);
  return ts.isIdentifier(held)
    ? isHandedShell(held)
    : ts.isCallExpression(held) &&
        isHook(value.getSourceFile(), held.expression);
}

function isWired(form: Element): boolean {
  const ref = attributeOf(form, "ref");
  return (
    ref !== undefined &&
    ts.isPropertyAccessExpression(ref) &&
    ref.name.text === "formRef" &&
    isShell(ref.expression)
  );
}

function isSearch(form: Element): boolean {
  const method = attributeOf(form, "method");
  return (
    method !== undefined &&
    ts.isStringLiteralLike(method) &&
    method.text === "get"
  );
}

function formsIn(file: ts.SourceFile): Element[] {
  return elementsIn(file).filter((element) => tagOf(element) === "form");
}

/**
Each `<form>` that saves and is not wired, by its file.
*/
function handRolledIn(tree: SourceTree): string[] {
  return tree.naming("<form").flatMap((file) =>
    formsIn(file)
      .filter((form) => !isSearch(form) && !isWired(form))
      .map(() => file.fileName),
  );
}

const TREE = appTree();

function countHandRolled(markup: string, props: string): number {
  return handRolledIn(
    new SourceTree({
      "src/modules/a/components/A.tsx": `import { useFormSubmit, useFormSubmit as useSave, type FormShell } from "../../../ui";
        interface Props { readonly shell: FormShell }
        export function A(${props}) { ${markup} }`,
    }),
  ).length;
}

const BARE = "<form onSubmit={go}>x</form>";
const SEARCH = '<form method="get" className="x"><input name="q" /></form>';
const HELD = "const form = useFormSubmit(o);";
const WIRED = "<form ref={form.formRef} />";

describe("forms use the primitives", () => {
  it("found forms to check, so nothing below is vacuous", () => {
    const forms = TREE.naming("<form").flatMap((file) => formsIn(file));
    expect(forms.length).toBeGreaterThan(20);
    expect(forms.filter((form) => isSearch(form)).length).toBeGreaterThan(1);
  });

  it("wires every form that saves through useFormSubmit", () => {
    expect(
      handRolledIn(TREE),
      "wire the form through useFormSubmit / FormShell from ui/ (see .claude/rules/ui.md §Forms)",
    ).toEqual([]);
  });

  it.each([
    ["the hook's own", `${HELD} return ${WIRED};`],
    [
      "the hook under another name",
      `const form = useSave(o); return ${WIRED};`,
    ],
    [
      "a hook of its file's own",
      `const form = useMine(); return ${WIRED}; } function useMine() { return useFormSubmit(o);`,
    ],
    ["one handed a shell", `return ${WIRED};`, "{ form }: { form: FormShell }"],
    [
      "one whose props are named",
      "return <form ref={shell.formRef} />;",
      "{ shell }: Readonly<Props>",
    ],
    ["a search", `return ${SEARCH};`],
    ["a comment about one", `// ${BARE}`],
  ])("passes %s", (_name, markup, props = "") => {
    expect(countHandRolled(markup, props)).toBe(0);
  });

  it.each([
    ["a bare form", `return ${BARE};`],
    ["a bare form beside a search", `return <>${SEARCH}${BARE}</>;`],
    ["a bare form beside a wired one", `${HELD} return <>${WIRED}${BARE}</>;`],
    ["a hook called and never wired", `${HELD} return ${BARE};`],
    ["a ref of its own", "const own = useRef(); return <form ref={own} />;"],
    [
      "a shell from somewhere else",
      "const form = useOther(); return <form ref={form.formRef} />;",
    ],
    [
      "a shell its props don't say",
      `return ${WIRED};`,
      "{ form }: { form: Mine }",
    ],
    [
      "a hook of its file's own that may answer otherwise",
      `const form = useMine(); return ${WIRED}; } function useMine() { if (x) return other; return useFormSubmit(o);`,
    ],
    [
      "a shell its props give to another name",
      `return ${WIRED};`,
      "{ form, other }: { form: Mine; other: FormShell }",
    ],
    ["a method worked out as it runs", "return <form method={how} />;"],
  ])("refuses %s", (_name, markup, props = "") => {
    expect(countHandRolled(markup, props)).toBe(1);
  });
});
