import ts from "typescript";
import { describe, expect, it } from "vitest";

import { hasModifier } from "../../scripts/diagrams/syntax";
import { appTree, lastNameOf, SourceTree, takenBy } from "./source-tree";

/**
 * Every runner's write purges their public pages with the purge counted
 * against them (`purgePublicPagesFor`, `ops/public-web/edge-purge.ts`), so
 * one runner's writes cannot spend the account's whole purge allowance.
 * The uncounted `purgePublicPages` is for the Desk and the crons.
 *
 * Two halves hold it:
 *
 * - **The compiler.** A callee that purges for a runner's write takes the
 *   purge as a required parameter, with no default: feed's deletes
 *   (`entries/retract.ts`), `submitVerdict` and `claimUsername`. A server
 *   function cannot reach one without naming a purge.
 * - **This test**, on what is named. A server function outside the Desk
 *   (`requireAdmin`) never names the uncounted purge. Anywhere else in the
 *   modules, only the declarations in `UNCOUNTED` name it, each for a
 *   reason, and no server function outside the Desk reaches one of them,
 *   directly or through whatever calls it.
 *
 * A name is followed through an import or a re-export that changes it, and
 * is otherwise matched as written: two things of one name count as one, so
 * this reaches further than it should, never less far.
 */
/**
The purges are defined here, and named here by design.
*/
const PURGES_HOME = "src/modules/ops/public-web/";

/**
 * Every declaration outside `ops/public-web` that names the uncounted
 * purge, and why that is right. A declaration that names it and has no
 * row fails, and so does a row whose declaration no longer names it.
 */
const UNCOUNTED: Readonly<Record<string, string>> = {
  "account/handles/username.ts forceRename":
    "its default: the Desk's rename of a runner's handle",
  "account/purge/purge.ts livePurgeDeps":
    "account deletion's purge, a cron: every page of the account goes, once, after its last run",
  "dispatch/scheduled.ts reconcileReportHides":
    "a cron that finishes the hide a report owed",
  "feed/moderation/moderation.ts moderateContent":
    "its default: the Desk's Remove, takedown and quarantine",
  "feed/moderation/removal-requests.ts decideRemovalRequest":
    "its default: the Desk's Take it down on a removal request, passed to its takedown",
};

const UNCOUNTED_PURGE = "purgePublicPages";

interface Declared {
  /**
  Where it is: `account/handles/username.ts forceRename`.
  */
  readonly name: string;
  /**
  Every name its code uses, as its own module exports it.
  */
  readonly uses: readonly string[];
  readonly isServerFunction: boolean;
  readonly isTheDesks: boolean;
}

function boundNames(name: ts.BindingName): string[] {
  return ts.isIdentifier(name)
    ? [name.text]
    : name.elements.flatMap((element) =>
        ts.isOmittedExpression(element) ? [] : boundNames(element.name),
      );
}

/**
The names a top-level statement declares, each with the code behind it.
*/
function declaredBy(statement: ts.Statement): [string, ts.Node][] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((declaration) =>
      boundNames(declaration.name).map((name): [string, ts.Node] => [
        name,
        declaration,
      ]),
    );
  }
  if (ts.isExportDeclaration(statement)) {
    return statement.exportClause !== undefined &&
      ts.isNamedExports(statement.exportClause)
      ? statement.exportClause.elements.map((element) => [
          element.name.text,
          element,
        ])
      : [];
  }
  if (ts.isImportDeclaration(statement)) return [];
  const isNamed =
    (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) &&
    statement.name !== undefined;
  if (isNamed) return [[statement.name.text, statement]];
  const isDefault =
    ts.isExportAssignment(statement) ||
    hasModifier(statement, ts.SyntaxKind.DefaultKeyword);
  return [[isDefault ? "default" : "(on load)", statement]];
}

/**
The names a declaration's code uses, and those it calls, as written.
*/
function namesIn(code: ts.Node): { used: string[]; called: string[] } {
  const used: string[] = [];
  const called: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) {
      used.push(node.text);
    }
    if (ts.isCallExpression(node)) {
      called.push(lastNameOf(node.expression) ?? "");
    }
    ts.forEachChild(node, visit);
  };
  visit(code);
  return { used, called };
}

function declarationsIn(tree: SourceTree): Declared[] {
  return tree.paths
    .filter(
      (at) => at.startsWith("src/modules/") && !at.startsWith(PURGES_HOME),
    )
    .flatMap((at) => tree.file(at) ?? [])
    .flatMap((file) => {
      const original = new Map(
        takenBy(file)
          .filter(({ name }) => name !== "*" && name !== "default")
          .flatMap(({ local, name }) =>
            local === undefined ? [] : [[local, name] as const],
          ),
      );
      const nameOf = (text: string) => original.get(text) ?? text;
      const home = file.fileName.replace("src/modules/", "");
      return file.statements
        .flatMap((statement) => declaredBy(statement))
        .map(([name, code]) => {
          const { used, called } = namesIn(code);
          const calls = new Set(called.map((text) => nameOf(text)));
          return {
            name: `${home} ${name}`,
            uses: used.map((text) => nameOf(text)),
            isServerFunction: calls.has("createServerFn"),
            isTheDesks: calls.has("requireAdmin"),
          };
        });
    });
}

/**
The bare name a declaration is declared under: `forceRename`.
*/
function shortName(name: string): string {
  return name.slice(name.lastIndexOf(" ") + 1);
}

function doesUseAny({ uses }: Declared, names: ReadonlySet<string>): boolean {
  return uses.some((name) => names.has(name));
}

/**
 * The bare names of the `UNCOUNTED` declarations and of every declaration
 * that names one, followed until nothing new is reached.
 */
function reachingUncounted(declarations: readonly Declared[]): Set<string> {
  const reached = new Set(
    Object.keys(UNCOUNTED).map((name) => shortName(name)),
  );
  let isGrowing = true;
  while (isGrowing) {
    const added = declarations.filter(
      (declared) =>
        !reached.has(shortName(declared.name)) &&
        !declared.isServerFunction &&
        doesUseAny(declared, reached),
    );
    for (const { name } of added) reached.add(shortName(name));
    isGrowing = added.length > 0;
  }
  return reached;
}

/**
Everything that names the uncounted purge, bar the Desk's own functions.
*/
function namingUncounted(declarations: readonly Declared[]): string[] {
  return declarations
    .filter(
      ({ uses, isServerFunction, isTheDesks }) =>
        uses.includes(UNCOUNTED_PURGE) && !(isServerFunction && isTheDesks),
    )
    .map(({ name }) => name)
    .toSorted((a, b) => a.localeCompare(b));
}

/**
The runners' server functions that reach a declaration in `UNCOUNTED`.
*/
function runnersReaching(declarations: readonly Declared[]): string[] {
  const reached = reachingUncounted(declarations);
  return declarations
    .filter(
      (declared) =>
        declared.isServerFunction &&
        !declared.isTheDesks &&
        doesUseAny(declared, reached),
    )
    .map(({ name }) => name);
}

describe("every runner write's purge is the counted one", () => {
  const app = appTree();
  const declarations = declarationsIn(app);

  it("finds the server functions it checks", () => {
    // A scan that found nothing would pass everything below.
    const runners = declarations.filter(
      ({ isServerFunction, isTheDesks }) => isServerFunction && !isTheDesks,
    );
    expect(runners.map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        "runs/functions.ts deleteRunFn",
        "account/functions.ts claimUsernameFn",
        "feed/functions.ts retractEntryAction",
      ]),
    );
  });

  it("the uncounted purge is named only where a row here says why", () => {
    // Never by a runner's server function: no row here is one.
    const rows = Object.keys(UNCOUNTED)
      // Stryker's rewrite of a file hides it from the scan.
      .filter((name) =>
        app.paths.includes(`src/modules/${name.split(" ", 1)[0] ?? ""}`),
      )
      .toSorted((a, b) => a.localeCompare(b));
    expect(namingUncounted(declarations)).toStrictEqual(rows);
  });

  it("no server function outside the Desk reaches a declaration that purges uncounted", () => {
    expect(runnersReaching(declarations)).toStrictEqual([]);
  });

  const FN = "export const goFn = createServerFn().handler(async () => {";
  const planted = (source: string, more: Record<string, string> = {}) =>
    declarationsIn(
      new SourceTree({ "src/modules/feed/functions.ts": source, ...more }),
    );

  it.each([
    ["by its own name", `${FN} await purgePublicPages(why)(tags); });`],
    [
      "under another name",
      `import { purgePublicPages as purge } from "../ops/public-web";\n${FN} await purge(why)(tags); });`,
    ],
    [
      "off the whole module",
      `import * as web from "../ops/public-web";\n${FN} await web.purgePublicPages(why)(tags); });`,
    ],
    [
      "in a template's hole",
      `${FN} return \`\${await purgePublicPages(why)(tags)}\`; });`,
    ],
  ])("sees a runner's function name it %s", (_how, source) => {
    expect(namingUncounted(planted(source))).toStrictEqual([
      "feed/functions.ts goFn",
    ]);
  });

  it.each([
    ["directly", `${FN} await forceRename(id); });`, {}],
    [
      "under another name",
      `import { forceRename as rename } from "../account";\n${FN} await rename(id); });`,
      {},
    ],
    [
      "through a function that calls it",
      `${FN} await tidy(id); });`,
      {
        "src/modules/feed/tidy.ts":
          "export async function tidy(id: string) { await forceRename(id); }",
      },
    ],
    [
      "through a door that renames it",
      `import { rename } from "../account";\n${FN} await rename(id); });`,
      {
        "src/modules/account/index.ts":
          'export { forceRename as rename } from "./handles/username";',
      },
    ],
    [
      "through a class",
      `${FN} await new Tidier().go(id); });`,
      {
        "src/modules/feed/tidy.ts":
          "export class Tidier { go(id: string) { return forceRename(id); } }",
      },
    ],
  ])("sees a runner's function reach one %s", (_how, source, more) => {
    expect(runnersReaching(planted(source, more))).toStrictEqual([
      "feed/functions.ts goFn",
    ]);
  });

  it.each([
    ["the counted purge", `${FN} await purgePublicPagesFor(id)(tags); });`],
    ["a comment", `${FN} /* purgePublicPages, forceRename */ });`],
    [
      "the Desk's own function",
      `${FN} await requireAdmin(); await purgePublicPages(why)(tags); });`,
    ],
  ])("leaves %s alone", (_what, source) => {
    const declared = planted(source);
    expect(namingUncounted(declared)).toStrictEqual([]);
    expect(runnersReaching(declared)).toStrictEqual([]);
  });
});
