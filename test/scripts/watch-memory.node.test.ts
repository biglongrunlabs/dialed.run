/**
 * `scripts/watch-memory.sh` runs a mutation shard and prints the least
 * memory the machine had left. It must never decide a shard's result, so its
 * exit status is always the command's. The commands here change a stand-in
 * for `/proc/meminfo` as they go.
 */
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, onTestFinished } from "vitest";

import { withoutGitEnv } from "./git-env";

const SCRIPT = path.resolve("scripts/watch-memory.sh");
const GB = 1_048_576;

/**
A `/proc/meminfo` with this many GB available, and this many of swap in use.
*/
function meminfo(available: number, swap: number): string {
  return [
    `MemTotal:       ${String(16 * GB)} kB`,
    `MemFree:        ${String(GB)} kB`,
    `MemAvailable:   ${String(available * GB)} kB`,
    `SwapTotal:      ${String(4 * GB)} kB`,
    `SwapFree:       ${String((4 - swap) * GB)} kB`,
    "",
  ].join("\n");
}

function watch(command: string, start?: string) {
  const directory = mkdtempSync(path.join(tmpdir(), "watch-memory-"));
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });
  const at = (name: string): string => path.join(directory, name);
  if (start !== undefined) writeFileSync(at("now"), start);
  writeFileSync(at("low"), meminfo(6, 0));
  writeFileSync(at("lower"), meminfo(2, 1));
  writeFileSync(at("summary"), "");
  const run = spawnSync(SCRIPT, ["sh", "-c", command], {
    cwd: directory,
    encoding: "utf8",
    env: {
      ...withoutGitEnv(process.env),
      EVERY: "0.05",
      GITHUB_STEP_SUMMARY: at("summary"),
      MEMINFO: at("now"),
      TMPDIR: directory,
    },
    timeout: 30_000,
    killSignal: "SIGKILL",
  });
  return {
    status: run.status,
    out: run.stdout,
    summary: readFileSync(at("summary"), "utf8"),
    left: readdirSync(directory).filter((name) => name.startsWith("tmp.")),
  };
}

/**
 * Holds the command until the script has a sample of this phase with this
 * many GB available, so each change comes after the sample before it, however
 * busy the machine is. It gives up after about 20 s, and the test then fails.
 */
function untilSampled(phase: string, available: number): string {
  const sample = ` ${phase} ${String(available * GB)} `;
  return `for i in $(seq 400); do grep -q '${sample}' tmp.* && break; sleep 0.05; done`;
}

const FIRST_RUN = `cp low now; ${untilSampled("first", 6)}`;
const MUTANTS = [
  "echo 'INFO DryRunExecutor Initial test run succeeded. Ran 9 tests' >stryker.log",
  // The memory drops only once a sample has counted for the mutants: a
  // sample looks at the log first and at the memory after.
  untilSampled("mutants", 6),
  "cp lower now",
  untilSampled("mutants", 2),
].join("; ");

describe("a mutation shard's memory", () => {
  it("gives the first run and the mutants a low point each, in the log and the summary", () => {
    const run = watch(`${FIRST_RUN}; ${MUTANTS}`, meminfo(12, 0));
    const line =
      "memory: least available of 16.0 GB: 6.0 GB in the first run (minute 0), 2.0 GB in the mutants (minute 0), most swap 1.0 GB (minute 0)\n";
    expect(run.status).toBe(0);
    expect(run.out).toBe(line);
    expect(run.summary).toBe(line);
  });

  it("names only the first run when the shard never got past it", () => {
    const run = watch(`${FIRST_RUN}; exit 1`, meminfo(12, 0));
    expect(run.status).toBe(1);
    expect(run.out).toBe(
      "memory: least available of 16.0 GB: 6.0 GB in the first run (minute 0), most swap 0.0 GB (minute 0)\n",
    );
  });

  it.each([0, 1, 7])(
    "passes the command's own status on, %i, where memory can't be read",
    (status) => {
      const run = watch(`echo working; sleep 0.2; exit ${String(status)}`);
      expect(run.status).toBe(status);
      expect(run.out).toBe("working\nmemory: not measured\n");
    },
  );

  it("leaves no samples behind", () => {
    expect(watch("sleep 0.2", meminfo(12, 0)).left).toStrictEqual([]);
  });
});
