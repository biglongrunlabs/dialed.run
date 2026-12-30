import { describe, expect, it } from "vitest";

import { appTree, SourceTree, wordsIn } from "./source-tree";

/**
 * **Nothing renders the `disabled` attribute.**
 *
 * `docs/product.md` §Forms & failure: a disabled control drops focus and
 * stops announcing, so a submit in flight is `aria-disabled` + `aria-busy`
 * (`inFlight()` in `ui/form.tsx`) and the double-submit guard lives in the
 * handler. A control that cannot act is `aria-disabled`, never `disabled`.
 *
 * The word is written nowhere in the app's code, so any use of it as a
 * name is refused: an attribute, a key spread into props, a prop, a write
 * to an element. What it leaves alone is every other name and text it is
 * part of: `aria-disabled`, Tailwind's `disabled:` variant, a sentence.
 */
function disabledIn(tree: SourceTree): string[] {
  return tree
    .naming("disabled")
    .filter((file) => wordsIn(file).includes("disabled"))
    .map(({ fileName }) => fileName);
}

const TREE = appTree();

function isRefused(code: string): boolean {
  return disabledIn(new SourceTree({ "src/ui/a.tsx": code })).length > 0;
}

describe("no disabled attribute", () => {
  it("found the components, so nothing below is vacuous", () => {
    expect(TREE.paths.length).toBeGreaterThan(400);
    expect(
      TREE.naming("aria-disabled").map(({ fileName }) => fileName),
    ).toContain("src/ui/form.tsx");
  });

  it("is written nowhere in the app", () => {
    expect(
      disabledIn(TREE),
      "use aria-disabled (+ aria-busy in flight) and guard in the handler (see .claude/rules/ui.md §Forms)",
    ).toEqual([]);
  });

  it.each([
    "const a = <button disabled>x</button>;",
    "const a = <button disabled={busy} />;",
    "const a = <input disabled/>;",
    "const p = { disabled: true };",
    "const p = { disabled:true };",
    'const p = { "disabled": true };',
    "const p = {disabled};",
    'const p = { ["disabled"]: true };',
    "function A({ disabled }) {}",
    "interface Props { disabled?: boolean }",
    "button.disabled = true;",
    'button.setAttribute("disabled", "");',
  ])("refuses %s", (code) => {
    expect(isRefused(code)).toBe(true);
  });

  it.each([
    "const a = <button aria-disabled={busy} />;",
    'const p = { "aria-disabled": true };',
    'const a = <a className="disabled:opacity-40" />;',
    "const a = <p>never disabled </p>;",
    "// never disabled \n",
  ])("passes %s", (code) => {
    expect(isRefused(code)).toBe(false);
  });
});
