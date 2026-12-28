import { globSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * No file in `src/` is imported only for what it does at load (#854).
 *
 * `package.json`'s `sideEffects` tells the bundler that our modules do
 * nothing at load but declare, so it can leave out one whose exports a page
 * doesn't use. That is what keeps a barrel (`ui/index.ts`) from putting every
 * screen's parts in the first load. The cost is that `import "./setup"` runs
 * under vitest and is dropped, silently, from the build. Import a name from
 * the module and call it instead. CSS is the one exception, and
 * `sideEffects` names it.
 *
 * Whether the setting still works is `check:bundle`'s budget to say.
 */
const BARE_IMPORT = /^import ["'](?<path>[^"']+)["']/gmu;

function droppedFromTheBuild(source: string): string[] {
  return Array.from(
    source.matchAll(BARE_IMPORT),
    (match) => match.groups?.path ?? "",
  ).filter((path) => !path.endsWith(".css"));
}

describe("a module imported only for its side effects", () => {
  it("is found in a source that has one", () => {
    const source = [
      'import { a } from "./a";',
      'import "./setup";',
      'import "../styles.css";',
    ].join("\n");
    expect(droppedFromTheBuild(source)).toStrictEqual(["./setup"]);
  });

  it("is nowhere in src", () => {
    const files = globSync("src/**/*.{ts,tsx}");
    expect(files.length).toBeGreaterThan(500);
    const found = files.flatMap((file) =>
      droppedFromTheBuild(readFileSync(file, "utf8")).map(
        (path) => `${file}: ${path}`,
      ),
    );
    expect(found).toStrictEqual([]);
  });
});
