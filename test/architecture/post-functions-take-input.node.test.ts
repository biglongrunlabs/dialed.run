import { describe, expect, it } from "vitest";

import { buildersIn, serverFunctionsIn } from "./server-functions";
import { appTree, SourceTree } from "./source-tree";

/**
 * **Every POST server function has a validator** (SA-M25, design 230).
 *
 * A POST server function writes, and a write is made only by a call that
 * carries the input saying it is one. A function that takes none says so
 * with `lib/no-input`'s `noInput`, and its callers send `{ data: {} }`: a
 * call that carries nothing at all is refused before the handler runs.
 *
 * Read from the parsed source, because a `functions.ts` cannot be imported
 * by a test (`server-functions-are-glue` says why). It cannot see whether a
 * validator refuses `undefined`; every one today parses a `z.object`, a
 * union of them, or a `FormData`, and a new one is a review point.
 */

/**
The POST server functions whose own builder is given no validator before
its handler.
*/
function takingNoInput(tree: SourceTree): string[] {
  return serverFunctionsIn(tree)
    .filter(({ method }) => method === "POST")
    .filter((door) =>
      buildersIn(door).some(({ chain }) => {
        const steps = chain.map(({ name }) => name);
        const validator = steps.indexOf("validator");
        return validator === -1 || validator > steps.indexOf("handler");
      }),
    )
    .map(({ name }) => name);
}

describe("POST server functions take input", () => {
  const app = appTree();

  it("finds the POST functions it checks", () => {
    // A scan that matched nothing would pass everything below.
    const posts = serverFunctionsIn(app).filter(
      ({ method }) => method === "POST",
    );
    expect(posts.length).toBeGreaterThan(80);
  });

  it("gives every one a validator, ahead of its handler", () => {
    expect(takingNoInput(app)).toStrictEqual([]);
  });

  it.each([
    [
      "none",
      'export const goFn = createServerFn({ method: "POST" }).handler(() => go());',
    ],
    [
      "one after its handler",
      'export const goFn = createServerFn({ method: "POST" }).handler(() => go()).validator(noInput);',
    ],
    [
      "none, in a comment",
      'export const goFn = createServerFn({ method: "POST" })\n// .validator(noInput)\n.handler(() => go());',
    ],
    [
      "one inside its handler, on something else",
      'export const goFn = createServerFn({ method: "POST" }).handler(() => form.validator(go));',
    ],
    [
      "none, the builder under another name",
      'import { createServerFn as fn } from "@tanstack/react-start";\nexport const goFn = fn({ method: "POST" }).handler(() => go());',
    ],
    [
      "none, with another option beside its method",
      'export const goFn = createServerFn({ method: "POST", strict: true }).handler(() => go());',
    ],
    [
      "none, held before it is handled",
      'const goFn = createServerFn({ method: "POST" });\nexport const go = goFn.handler(() => go());',
    ],
  ])("refuses a POST with %s", (_, source) => {
    expect(
      takingNoInput(
        new SourceTree({ "src/modules/feed/functions.ts": source }),
      ),
    ).toStrictEqual(["feed/functions.ts goFn"]);
  });

  it("passes a POST with its validator, and a GET with none", () => {
    expect(
      takingNoInput(
        new SourceTree({
          "src/modules/feed/functions.ts": `
            export const goFn = createServerFn({ method: "POST" }).validator(noInput).handler(() => go());
            export const readFn = createServerFn({ method: "GET" }).handler(() => read());`,
        }),
      ),
    ).toStrictEqual([]);
  });
});
