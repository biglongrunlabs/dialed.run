/**
 * The import graph `select.ts` decides from (design 259): every file under
 * `src`, `test`, `e2e`, `scripts` and `acceptance`, with `design`'s scripts,
 * and the local imports between them as dependency-cruiser resolves them
 * (the same resolver the commit gate's boundary rules use, tsconfig aliases
 * included).
 *
 * Imports are all it holds. A file read by name, loaded by a glob or run as
 * a program is not in it (design 478, "What it cannot see").
 *
 * Type-only imports are left out: they run nothing, so they cannot change
 * whether a mutant is killed.
 */
import { cruise, type IModule } from "dependency-cruiser";
import extractTSConfig from "dependency-cruiser/config-utl/extract-ts-config";

import type { Graph } from "./select";

const ENTRIES = ["src", "test", "e2e", "scripts", "acceptance", "design/*.js"];

async function cruiseOurFiles(): Promise<readonly IModule[]> {
  const { output } = await cruise(
    ENTRIES,
    {
      doNotFollow: { path: "node_modules" },
      tsConfig: { fileName: "tsconfig.json" },
      tsPreCompilationDeps: false,
    },
    undefined,
    { tsConfig: extractTSConfig("tsconfig.json") },
  );
  if (typeof output === "string") {
    throw new TypeError("expected the cruise as modules, got text");
  }
  return output.modules;
}

/**
A module's local imports, as resolved: no package, and nothing that did not
resolve.
*/
export function localImports(module: Pick<IModule, "dependencies">): string[] {
  return module.dependencies
    .filter(
      ({ couldNotResolve, resolved }) =>
        !couldNotResolve && !resolved.startsWith("node_modules/"),
    )
    .map(({ resolved }) => resolved);
}

export async function readGraph(): Promise<Graph> {
  const modules = await cruiseOurFiles();
  return new Map(
    modules
      .filter(({ source }) => !source.startsWith("node_modules/"))
      .map((module) => [module.source, localImports(module)]),
  );
}
