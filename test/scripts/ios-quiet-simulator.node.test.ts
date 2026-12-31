/**
 * CI's simulators leave most of iOS's own services off, so the tests have the
 * processor. `ios/scripts/quiet-simulator` writes the list a simulator reads
 * at its first boot. What is checked is that every name on the list is in
 * what it writes, and that `ios.yml` calls it before the boot: later it does
 * nothing, and the tests would only be slower.
 *
 * In the `node` project because it runs a shell.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it, onTestFinished } from "vitest";

import { withoutGitEnv } from "./git-env";

const LIST = "ios/scripts/lib/simulator-services-off.txt";
const WORKFLOW = ".github/workflows/ios.yml";

/**
Runs the script with a folder of its own for the simulators' state.
*/
function quiet(...args: readonly string[]) {
  const state = mkdtempSync(path.join(os.tmpdir(), "quiet-simulator-"));
  onTestFinished(() => {
    rmSync(state, { recursive: true, force: true });
  });
  const { status } = spawnSync(
    "/bin/sh",
    ["ios/scripts/quiet-simulator", ...args],
    {
      encoding: "utf8",
      env: { ...withoutGitEnv(process.env), SIM_STATE_DIR: state },
      timeout: 60_000,
      killSignal: "SIGKILL",
    },
  );
  return { status, state };
}

describe("a simulator with its own services off", () => {
  it("is given every service on the list, where it looks for them", () => {
    const names = readFileSync(LIST, "utf8").split("\n").filter(Boolean);
    expect(new Set(names).size).toBe(names.length);
    const { status, state } = quiet("A-SIMULATOR");
    expect(status).toBe(0);
    const written = readFileSync(
      path.join(
        state,
        "com.apple.CoreSimulator.SimDevice.A-SIMULATOR",
        "disabled.plist",
      ),
      "utf8",
    );
    const keys = Array.from(
      written.matchAll(/<key>([^<]+)<\/key><true\/>/gu),
      (match) => match[1],
    );
    expect(keys).toStrictEqual(names);
  });

  it("must be named", () => {
    expect(quiet().status).toBe(3);
    expect(quiet("--check").status).toBe(3);
  });

  it("is set up by ios.yml before its first boot", () => {
    const steps = readFileSync(WORKFLOW, "utf8");
    const set = steps.indexOf('ios/scripts/quiet-simulator "$udid"');
    const boot = steps.indexOf('simctl boot "$udid"');
    const check = steps.indexOf('ios/scripts/quiet-simulator --check "$udid"');
    expect(set).toBeGreaterThan(steps.indexOf("simctl create"));
    expect(boot).toBeGreaterThan(set);
    expect(check).toBeGreaterThan(boot);
  });
});
