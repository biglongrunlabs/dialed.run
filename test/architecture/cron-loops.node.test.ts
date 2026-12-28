/**
 * One bad row does not end a cron's pass (#1337).
 *
 * A loop over rows that awaits with no `try` inside it ends at the first
 * row that throws. The rows come in the same order each firing, so that
 * row keeps every later one from its turn each time: #892, #903 and #1190
 * were this. A bare `await` between a firing's steps does the same to the
 * steps after it (#278, #1038).
 *
 * **The loops.** The scan starts at the firings' entry
 * (`dispatch/scheduled.ts`) and follows every function named from there,
 * called or handed on. It reports a `for … of` that awaits something that
 * can throw past the loop. What it lets through, read from the code:
 *
 * - an await in a `try` whose `catch` does not throw, or with a `.catch`;
 * - a call to a function here whose own awaits are all let through;
 * - a loop reached only from inside such a `try` in another loop: it is
 *   one row's own work, and ends only that row;
 * - a loop over a list the code writes out, over `chunked(…)`, or over a
 *   closed set of names. Those are not rows (`dialed/in-list-bounded`
 *   passes the same lists).
 *
 * A loop that is right to stop carries, on the line before it,
 * `// loop-aborts -- <why, 20+ characters>`.
 *
 * **The steps.** In `scheduled.ts`, a function a firing passes through on
 * its way to `failuresOf` awaits only another such function. Any other
 * await sits in a `try` whose `catch` does not throw, or carries
 * `// step-aborts -- <why, 20+ characters>`. A `throw` from a step is
 * `failuresOf`'s to hold.
 *
 * An opt-out before nothing the scan reports is reported itself.
 *
 * Not covered: a `while` or counted `for` (here they page through one
 * statement), `Promise.all` over rows, and a throw that is not awaited.
 *
 * In the `node` project because it builds a TypeScript program from disk.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { markerLines, MIN_REASON, optOutAbove } from "../../eslint/opt-out";
import { isInstrumented } from "./source-text";

const CONFIG = ts.getParsedCommandLineOfConfigFile(
  "tsconfig.json",
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(
        ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      );
    },
  },
);

const OPTIONS: ts.CompilerOptions = { ...CONFIG?.options, noEmit: true };
const ROOT = process.cwd();
const ENTRY = "src/modules/dispatch/scheduled.ts";
const LOOP_MARKER = "loop-aborts";
const STEP_MARKER = "step-aborts";

type FunctionNode = ts.FunctionLikeDeclaration & { readonly body: ts.Node };

/**
`node`'s children, and theirs, down to but not into another function.
*/
function eachOwn(node: ts.Node, act: (child: ts.Node) => void): void {
  ts.forEachChild(node, (child) => {
    if (ts.isFunctionLike(child)) return;
    act(child);
    eachOwn(child, act);
  });
}

function hasOwn(node: ts.Node, isWanted: (child: ts.Node) => boolean): boolean {
  let isFound = false;
  eachOwn(node, (child) => {
    isFound ||= isWanted(child);
  });
  return isFound;
}

/**
Whether `at` is the block of a `try` whose `catch` keeps what it caught.
*/
function isHeldBlock(at: ts.Node): boolean {
  const { parent } = at;
  return (
    ts.isTryStatement(parent) &&
    parent.tryBlock === at &&
    parent.catchClause !== undefined &&
    !hasOwn(parent.catchClause, (child) => ts.isThrowStatement(child))
  );
}

/**
Whether a `try` between `node` and `top` holds what `node` throws.
*/
function isHeldWithin(node: ts.Node, top: ts.Node): boolean {
  for (let at = node; at !== top; at = at.parent) {
    if (isHeldBlock(at)) return true;
  }
  return false;
}

/**
Whether `node` is in a loop, in a `try` that costs only that turn of it.
*/
function isOneTurn(node: ts.Node): boolean {
  let isHeld = false;
  for (let at = node; !ts.isSourceFile(at.parent); at = at.parent) {
    if (ts.isFunctionLike(at.parent)) return false;
    isHeld ||= isHeldBlock(at);
    if (
      isHeld &&
      ts.isIterationStatement(at.parent, false) &&
      at.parent.statement === at
    ) {
      return true;
    }
  }
  return false;
}

function isFunctionWithBody(node: ts.Node | undefined): node is FunctionNode {
  return (
    node !== undefined &&
    (ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node)) &&
    node.body !== undefined
  );
}

class Scan {
  private readonly checker: ts.TypeChecker;
  private readonly reached = new Set<ts.Node>();
  private readonly judged = new Map<ts.Node, boolean>();
  readonly loops = new Set<ts.ForOfStatement>();

  constructor(
    readonly program: ts.Program,
    readonly root: string,
  ) {
    this.checker = program.getTypeChecker();
    this.reach(this.entry());
  }

  private reach(node: ts.Node): void {
    if (ts.isTypeNode(node)) return;
    if (ts.isForOfStatement(node)) this.loops.add(node);
    if (ts.isIdentifier(node)) {
      const value = this.valueOf(node);
      if (value !== undefined && !this.reached.has(value) && !isOneTurn(node)) {
        this.reached.add(value);
        this.reach(value);
      }
    }
    ts.forEachChild(node, (child) => {
      this.reach(child);
    });
  }

  /**
  The function, or the value, `src/` gives the name `name`.
  */
  private valueOf(name: ts.Node): ts.Node | undefined {
    let symbol = ts.isShorthandPropertyAssignment(name.parent)
      ? this.checker.getShorthandAssignmentValueSymbol(name.parent)
      : this.checker.getSymbolAtLocation(name);
    if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) {
      symbol = this.checker.getAliasedSymbol(symbol);
    }
    const declaration = symbol?.valueDeclaration;
    if (
      declaration?.getSourceFile().fileName.startsWith(`${this.root}/src/`) !==
      true
    ) {
      return undefined;
    }
    if (
      ts.isVariableDeclaration(declaration) ||
      ts.isPropertyAssignment(declaration)
    ) {
      return declaration.initializer;
    }
    return isFunctionWithBody(declaration) ? declaration : undefined;
  }

  private calleeOf(call: ts.CallExpression): FunctionNode | undefined {
    const { expression } = call;
    const value = this.valueOf(
      ts.isPropertyAccessExpression(expression) ? expression.name : expression,
    );
    return isFunctionWithBody(value) ? value : undefined;
  }

  private canThrow(awaited: ts.Expression): boolean {
    if (!ts.isCallExpression(awaited)) return true;
    const { expression } = awaited;
    if (
      ts.isPropertyAccessExpression(expression) &&
      expression.name.text === "catch"
    ) {
      return false;
    }
    const callee = this.calleeOf(awaited);
    return callee === undefined || this.isThrowing(callee);
  }

  private isThrowing(callee: FunctionNode): boolean {
    const known = this.judged.get(callee);
    if (known !== undefined) return known;
    // A call back to itself adds nothing its other awaits do not.
    this.judged.set(callee, false);
    const isThrowing =
      !ts.isBlock(callee.body) ||
      this.escapes(callee).length > 0 ||
      hasOwn(callee.body, (node) => this.isReturnedPromise(node));
    this.judged.set(callee, isThrowing);
    return isThrowing;
  }

  /**
  A promise handed back unawaited: no `try` around it holds its throw.
  */
  private isReturnedPromise(node: ts.Node): boolean {
    return (
      ts.isReturnStatement(node) &&
      node.expression !== undefined &&
      this.checker.getTypeAtLocation(node.expression).getProperty("then") !==
        undefined
    );
  }

  /**
  Whether a list's items are a union of the code's own names.
  */
  private isClosedSet(list: ts.Expression): boolean {
    const item = this.checker.getTypeAtLocation(list).getNumberIndexType();
    return (
      item?.isUnion() === true &&
      item.types.every((member) => member.isStringLiteral())
    );
  }

  private isWrittenByCall(call: ts.CallExpression): boolean {
    const { expression } = call;
    if (ts.isPropertyAccessExpression(expression)) {
      return (
        expression.name.text === "map" &&
        this.isWrittenOut(expression.expression)
      );
    }
    if (expression.getText() === "chunked") return true;
    const callee = this.calleeOf(call);
    const returned: ts.Expression[] = [];
    if (callee !== undefined) {
      eachOwn(callee.body, (node) => {
        if (ts.isReturnStatement(node) && node.expression !== undefined) {
          returned.push(node.expression);
        }
      });
    }
    return (
      returned.length > 0 && returned.every((value) => this.isWrittenOut(value))
    );
  }

  entry(): ts.SourceFile {
    const source = this.program.getSourceFile(`${this.root}/${ENTRY}`);
    if (source === undefined) throw new Error(`no ${ENTRY}`);
    return source;
  }

  /**
  The awaits under `top` that can throw past it.
  */
  escapes(top: ts.Node): ts.AwaitExpression[] {
    const found: ts.AwaitExpression[] = [];
    eachOwn(top, (node) => {
      if (
        ts.isAwaitExpression(node) &&
        !isHeldWithin(node, top) &&
        this.canThrow(node.expression)
      ) {
        found.push(node);
      }
    });
    return found;
  }

  /**
  Whether `list` is written in the code rather than read at run time.
  */
  isWrittenOut(list: ts.Expression): boolean {
    if (this.isClosedSet(list)) return true;
    if (ts.isArrayLiteralExpression(list)) {
      return list.elements.every(
        (element) =>
          !ts.isSpreadElement(element) || this.isWrittenOut(element.expression),
      );
    }
    if (ts.isBinaryExpression(list)) return this.isWrittenOut(list.right);
    if (ts.isIdentifier(list)) {
      const value = this.valueOf(list);
      return (
        value !== undefined &&
        ts.isExpression(value) &&
        this.isWrittenOut(value)
      );
    }
    return ts.isCallExpression(list) && this.isWrittenByCall(list);
  }

  /**
  The functions of the entry a firing passes through to `failuresOf`.
  */
  runners(): Set<FunctionNode> {
    const functions = this.entry().statements.filter((statement) =>
      isFunctionWithBody(statement),
    );
    const runners = new Set(
      functions.filter((fn) => nameOf(fn) === "failuresOf"),
    );
    let known = 0;
    while (known < runners.size) {
      known = runners.size;
      for (const fn of functions) {
        if (hasOwn(fn, (node) => this.isCallTo(node, runners))) runners.add(fn);
      }
    }
    return runners;
  }

  isCallTo(node: ts.Node, functions: ReadonlySet<FunctionNode>): boolean {
    if (!ts.isCallExpression(node)) return false;
    const callee = this.calleeOf(node);
    return callee !== undefined && functions.has(callee);
  }

  relative(source: ts.SourceFile): string {
    return source.fileName.slice(this.root.length + 1);
  }

  site(node: ts.Node): string {
    const source = node.getSourceFile();
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    return `${this.relative(source)}:${String(line + 1)}`;
  }
}

function nameOf(fn: ts.Node): string {
  return ts.isFunctionDeclaration(fn) ? (fn.name?.text ?? "") : "";
}

/**
 * The sites no opt-out covers, the opt-outs with too short a reason, and
 * the ones before nothing the scan reports.
 */
function unanswered(
  scan: Scan,
  marker: string,
  sites: readonly ts.Node[],
): string[] {
  const used = new Set<string>();
  const problems: string[] = [];
  for (const site of sites) {
    const optOut = optOutAbove(marker, site);
    if (optOut === undefined) {
      problems.push(`${scan.site(site)} can end the pass`);
      continue;
    }
    const at = `${scan.relative(optOut.sourceFile)}:${String(optOut.line + 1)}`;
    used.add(at);
    if (optOut.reason.length < MIN_REASON) {
      problems.push(
        `${at} gives no reason of ${String(MIN_REASON)} characters`,
      );
    }
  }
  for (const source of scan.program.getSourceFiles()) {
    if (!source.fileName.startsWith(`${scan.root}/src/`)) continue;
    for (const line of markerLines(marker, source)) {
      const at = `${scan.relative(source)}:${String(line + 1)}`;
      if (!used.has(at)) problems.push(`${at} is before nothing reported`);
    }
  }
  return problems;
}

/**
 * Every loop over rows that one row can end. A file stryker is rewriting
 * is not what a person wrote, so its loops are left out.
 */
function loopProblems(scan: Scan): string[] {
  const loops = [...scan.loops].filter(
    (loop) =>
      !isInstrumented(loop.getSourceFile().text) &&
      !scan.isWrittenOut(loop.expression) &&
      scan.escapes(loop.statement).length > 0,
  );
  return unanswered(scan, LOOP_MARKER, loops);
}

/**
Every await that can end a firing before its later steps.
*/
function stepProblems(scan: Scan): string[] {
  const runners = scan.runners();
  const awaits = [...runners].flatMap((runner) =>
    scan
      .escapes(runner)
      .filter((node) => !scan.isCallTo(node.expression, runners))
      .map((node) => statementOf(node)),
  );
  return unanswered(scan, STEP_MARKER, awaits);
}

function statementOf(node: ts.Node): ts.Node {
  return ts.isStatement(node) ? node : statementOf(node.parent);
}

const PROBE = `${ROOT}/__probe__`;

/**
A scan of `files` (paths under `src/`), read from memory.
*/
function probe(files: Readonly<Record<string, string>>): Scan {
  const contents = new Map(
    Object.entries(files).map(([name, code]) => [`${PROBE}/${name}`, code]),
  );
  const host = ts.createCompilerHost(OPTIONS);
  const readFile = host.readFile.bind(host);
  host.readFile = (name) => contents.get(name) ?? readFile(name);
  host.fileExists = (name) => contents.has(name) || ts.sys.fileExists(name);
  host.directoryExists = (name) =>
    name.startsWith(PROBE) || ts.sys.directoryExists(name);
  return new Scan(
    ts.createProgram([`${PROBE}/${ENTRY}`], { ...OPTIONS, types: [] }, host),
    PROBE,
  );
}

/**
The loops reported when a firing's one step is `job`, with `code` beside it.
*/
function loopsOf(code: string): string[] {
  return loopProblems(
    probe({
      [ENTRY]: `import { job } from "../job";
        export const steps = [() => job()];`,
      "src/modules/job.ts": code,
    }),
  ).map((problem) => problem.replace("src/modules/job.ts:", ""));
}

const ROWS = `
declare function rows(): Promise<string[]>;
declare function work(row: string): Promise<void>;
declare function report(error: unknown): void;
`;

/**
The lines of a probe's `code`, which follow the five `ROWS` takes.
*/
function job(body: string, beside = ""): string {
  return `${ROWS}export async function job() {
${body}
}
${beside}`;
}

const FIRST_LINE = 6;
const ENDS = "can end the pass";

describe("#1337 · one bad row does not end a cron's pass", () => {
  // A TypeScript program over everything a firing reaches: about 10 s on an
  // idle machine, so it gets the longer deadline `collection-calls` has.
  const WHOLE_APP_MS = 120_000;

  it(
    "finds no loop one row can end, and no step the last one can skip",
    () => {
      const scan = new Scan(
        ts.createProgram(
          [
            `${ROOT}/${ENTRY}`,
            ...(CONFIG?.fileNames ?? []).filter((name) =>
              name.endsWith(".d.ts"),
            ),
          ],
          OPTIONS,
        ),
        ROOT,
      );
      // The scan reached the crons' own loops and found the firing's spine,
      // so the two empty lists below are not vacuous.
      const files = [...scan.loops].map((loop) =>
        scan.relative(loop.getSourceFile()),
      );
      expect(files).toStrictEqual(
        expect.arrayContaining([
          "src/modules/weather/attach.ts",
          "src/modules/enrichment/abandon.ts",
          "src/modules/feed/moderation/moderation.ts",
          "src/modules/account/handles/handle-rescreen.ts",
        ]),
      );
      expect([...scan.runners()].map((runner) => nameOf(runner))).toStrictEqual(
        expect.arrayContaining([
          "handleScheduled",
          "runCron",
          "runHourly",
          "runDailyDigest",
        ]),
      );

      expect(loopProblems(scan)).toStrictEqual([]);
      expect(stepProblems(scan)).toStrictEqual([]);
    },
    WHOLE_APP_MS,
  );

  it("reports a loop with no try, and one whose catch throws again", () => {
    expect(
      loopsOf(
        job(`for (const row of await rows()) await work(row);
for (const row of await rows()) {
  try { await work(row); } catch (error) { if (row) throw error; }
}
for (const row of await rows()) {
  try { report(row); } catch (error) { report(error); }
  await work(row);
}`),
      ),
    ).toStrictEqual([
      `${String(FIRST_LINE)} ${ENDS}`,
      `${String(FIRST_LINE + 1)} ${ENDS}`,
      `${String(FIRST_LINE + 4)} ${ENDS}`,
    ]);
  });

  it("reads the function a loop calls: held inside, or let out", () => {
    expect(
      loopsOf(
        job(
          `for (const row of await rows()) await held(row);
for (const row of await rows()) await loose(row);
for (const row of await rows()) await handedBack(row);
for (const row of await rows()) await work(row).catch(report);`,
          `async function held(row: string) {
  try { await work(row); } catch (error) { report(error); }
}
async function loose(row: string) { await held(row); await work(row); }
async function handedBack(row: string) {
  try { return work(row); } catch (error) { report(error); }
}`,
        ),
      ),
    ).toStrictEqual([
      `${String(FIRST_LINE + 1)} ${ENDS}`,
      `${String(FIRST_LINE + 2)} ${ENDS}`,
    ]);
  });

  it("leaves one row's own loop to the try around its turn, and no other", () => {
    const inner = `async function pages(row: string) {
  for (const page of await rows()) await work(page);
}`;
    expect(
      loopsOf(
        job(
          `for (const row of await rows()) {
  try { await pages(row); } catch (error) { report(error); }
}`,
          inner,
        ),
      ),
    ).toStrictEqual([]);
    // Held outside any loop, the rows after the bad one are still lost.
    expect(
      loopsOf(
        job(`try { await pages(""); } catch (error) { report(error); }`, inner),
      ),
    ).toStrictEqual([`${String(FIRST_LINE + 3)} ${ENDS}`]);
  });

  it("passes a list the code writes out, and not one it reads", () => {
    expect(
      loopsOf(
        job(
          `const read = await rows();
for (const name of ["a", "b"]) await work(name);
for (const name of listed(1)) await work(name);
for (const name of kinds) await work(name);
for (const chunk of chunked(read)) await work(chunk);
for (const name of [...chunked(read).map(String), "a"]) await work(name);
for (const name of ["a", ...read]) await work(name);
for (const name of read.map(String)) await work(name);`,
          `declare const kinds: readonly ("a" | "b")[];
declare function chunked(list: string[]): string[];
function listed(at: number) { return [String(at), "b"]; }`,
        ),
      ),
    ).toStrictEqual([
      `${String(FIRST_LINE + 6)} ${ENDS}`,
      `${String(FIRST_LINE + 7)} ${ENDS}`,
    ]);
  });

  it("takes an opt-out with a reason, and reports a short or stray one", () => {
    expect(
      loopsOf(
        job(`// loop-aborts -- a later row is worked from what this one wrote
for (const row of await rows()) await work(row);
// loop-aborts -- because
for (const row of await rows()) await work(row);
// loop-aborts -- a reason that is long enough, before nothing
await rows();`),
      ),
    ).toStrictEqual([
      `${String(FIRST_LINE + 2)} gives no reason of 20 characters`,
      `${String(FIRST_LINE + 4)} is before nothing reported`,
    ]);
  });

  it("reports a bare await on a firing's way to its steps, and nothing in a step", () => {
    const scan = probe({
      [ENTRY]: `declare function write(): Promise<void>;
declare function report(error: unknown): void;
export async function handle() {
  await write();
  try { await write(); } catch (error) { report(error); }
  // step-aborts -- nothing after this can run without what it wrote
  await write();
  try { await run(); } catch (error) { report(error); throw error; }
}
async function run() {
  const failed = await failuresOf([async () => { await write(); }]);
  await write();
  return failed;
}
async function failuresOf(steps: (() => Promise<void>)[]) {
  for (const step of steps) {
    try { await step(); } catch (error) { report(error); }
  }
}
export async function aStep() { await write(); await write(); }`,
    });
    expect(stepProblems(scan)).toStrictEqual([
      `${ENTRY}:12 ${ENDS}`,
      `${ENTRY}:4 ${ENDS}`,
    ]);
  });
});
