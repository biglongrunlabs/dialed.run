/**
 * The dependency digests a Mutation report is measured under, and a PR's
 * seed is matched by (`.github/workflows/mutation.yml`):
 *
 *   node scripts/dependency-digest.ts            of the files here
 *   node scripts/dependency-digest.ts <commit>   of the files at a commit
 *
 * Prints `digest=…` and `toolchain=…`, a line each. The workflow writes
 * them to its outputs; `main-mutation-reports.sh` asks for a run's commit,
 * so it knows what a report was measured under without downloading it.
 *
 * The key hashed the whole lockfile once, so a prettier or tailwind bump
 * threw away every shard's stored verdicts and cost a full cold cycle, 32
 * minutes, to re-learn them. Two of three cold runs on 2026-09-10 were
 * exactly that. What can change whether a mutant is killed is what the code
 * imports at runtime and the stack that runs the tests; the linters, the
 * formatter, the clone detector and the build tooling cannot. So `digest`
 * covers every runtime dependency plus the test stack below. A zod or
 * drizzle bump can flip a verdict, so all of `dependencies` counts.
 *
 * `toolchain` covers the test stack alone. A Dependabot PR seeds by it, so
 * a runtime bump re-tests nothing but still runs every shard's dry run, and
 * a bump to the stack that runs the tests stays cold (owner, 2026-12-15,
 * #1888).
 *
 * Changing what either covers, or how it is written down, matches no report
 * main has stored: every PR then runs cold until main is measured again.
 *
 * Run by plain `node`, with nothing imported from outside it, so the shell
 * scripts beside it can call it in any checkout.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const RUNS_THE_TESTS =
  /^(?:@stryker-mutator\/|vitest$|@vitest\/|@cloudflare\/vitest-pool-workers$|@testing-library\/|happy-dom$|jsdom$)/u;

const LOCKFILE_LIMIT = 64 * 1024 * 1024;
/**
In a shard, git fetches the file from GitHub. A connection that stalls must
not hold the shard until its own cap, six hours away.
*/
const GIT_TIMEOUT_MS = 60_000;

const [commit] = process.argv.slice(2);

/**
A file as it is here, or at the commit asked about.
*/
function parsed(file: string): unknown {
  const text =
    commit === undefined
      ? readFileSync(file, "utf8")
      : execFileSync("/usr/bin/git", ["show", `${commit}:${file}`], {
          encoding: "utf8",
          maxBuffer: LOCKFILE_LIMIT,
          timeout: GIT_TIMEOUT_MS,
          killSignal: "SIGKILL",
        });
  return JSON.parse(text);
}

/**
The object under `key`, or an empty one: a missing list names nothing.
*/
function under(value: unknown, key: string): ReadonlyMap<string, unknown> {
  if (typeof value !== "object" || value === null) return new Map();
  const found: unknown = new Map<string, unknown>(Object.entries(value)).get(
    key,
  );
  return typeof found === "object" && found !== null
    ? new Map<string, unknown>(Object.entries(found))
    : new Map();
}

/**
By code unit, whatever the machine's language.
*/
function byCodeUnit(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

const manifest = parsed("package.json");
const locked = under(parsed("package-lock.json"), "packages");

function versionOf(name: string): string {
  const entry = locked.get(`node_modules/${name}`);
  return typeof entry === "object" && entry !== null && "version" in entry
    ? String(entry.version)
    : "missing";
}

function digestOf(names: readonly string[]): string {
  const pinned = names
    .toSorted(byCodeUnit)
    .map((name) => `${name}@${versionOf(name)}`)
    .join(",");
  return createHash("sha256").update(pinned).digest("hex").slice(0, 16);
}

/**
The packages package.json lists under `key`.
*/
function listed(key: string): string[] {
  return Array.from(under(manifest, key), ([name]) => name);
}

const testStack = listed("devDependencies").filter((name) =>
  RUNS_THE_TESTS.test(name),
);
process.stdout.write(
  `digest=${digestOf([...listed("dependencies"), ...testStack])}\ntoolchain=${digestOf(testStack)}\n`,
);
