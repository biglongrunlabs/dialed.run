/**
 * `scripts/install-browser.sh` (#2528): a CI runner's browser packages are
 * downloaded under a time limit, and from the next mirror when it runs out.
 * `sudo`, `timeout` and Playwright are stand-ins that record how they are
 * called, so nothing here touches apt; real apt was tried by hand, on Ubuntu
 * with a mirror that crawls.
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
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

const SCRIPT = path.resolve("scripts/install-browser.sh");
const AZURE = "https://azure.archive.ubuntu.com/ubuntu/\tpriority:1";
const UBUNTU = "https://archive.ubuntu.com/ubuntu/\tpriority:2";
const SECURITY = "https://security.ubuntu.com/ubuntu/\tpriority:3";

function executable(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  chmodSync(file, 0o755);
}

/**
Runs the script with each download ending in the next of `downloads`: 0 is a
good one, 124 is `timeout` stopping one that ran out of time.
*/
function install(downloads: readonly number[], mirrors?: readonly string[]) {
  const directory = mkdtempSync(path.join(tmpdir(), "install-browser-"));
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });
  const list = path.join(directory, "apt-mirrors.txt");
  if (mirrors !== undefined) writeFileSync(list, `${mirrors.join("\n")}\n`);
  const calls = path.join(directory, "calls");
  writeFileSync(calls, "");
  writeFileSync(path.join(directory, "ends"), downloads.join("\n"));
  const bin = path.join(directory, "bin");
  executable(path.join(bin, "sudo"), '#!/bin/sh\nexec "$@"\n');
  // timeout -k 10 <seconds> env APT_CONFIG=<file> <node> <playwright> …
  executable(
    path.join(bin, "timeout"),
    `#!/bin/sh
echo "download, limit $3: $(cat "\${5#APT_CONFIG=}") $8 $9" >>"$CALLS"
end=$(sed -n 1p "$ENDS")
sed -i.bak 1d "$ENDS"
exit "$end"
`,
  );
  executable(
    path.join(bin, "npx"),
    '#!/bin/sh\necho "npx $*" >>"$CALLS"\nexit "${INSTALL_ENDS:-0}"\n',
  );
  const run = spawnSync(SCRIPT, ["webkit"], {
    cwd: directory,
    encoding: "utf8",
    env: {
      ...withoutGitEnv(process.env),
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      APT_MIRRORS: list,
      CALLS: calls,
      ENDS: path.join(directory, "ends"),
    },
    timeout: 30_000,
    killSignal: "SIGKILL",
  });
  return {
    status: run.status,
    out: run.stdout,
    calls: readFileSync(calls, "utf8").trimEnd().split("\n"),
    mirrors: () => readFileSync(list, "utf8").trimEnd().split("\n"),
  };
}

const DOWNLOAD = 'APT::Get::Download-Only "true"; install-deps webkit';
const FIRST = `download, limit 90: ${DOWNLOAD}`;
const SECOND = `download, limit 300: ${DOWNLOAD}`;
const INSTALL = "npx --no-install playwright install --with-deps webkit";

describe("the browser install on a CI runner", () => {
  it("downloads the packages, then installs, and leaves the mirrors alone", () => {
    const run = install([0], [AZURE, UBUNTU, SECURITY]);
    expect(run.status).toBe(0);
    expect(run.calls).toStrictEqual([FIRST, INSTALL]);
    expect(run.mirrors()).toStrictEqual([AZURE, UBUNTU, SECURITY]);
    expect(run.out).toMatch(
      /^install-browser: attempt 1 downloaded webkit's packages in \d+ s$/mu,
    );
  });

  it.each([
    ["runs out of time", 124, "ran out of time after"],
    ["has to be killed", 137, "ran out of time after"],
    ["is refused", 100, "failed after"],
  ])(
    "goes on from the next mirror when the first download %s",
    (_, end, says) => {
      const run = install([end, 0], [AZURE, UBUNTU, SECURITY]);
      expect(run.status).toBe(0);
      expect(run.calls).toStrictEqual([FIRST, SECOND, INSTALL]);
      expect(run.mirrors()).toStrictEqual([UBUNTU, SECURITY]);
      expect(run.out).toContain(`install-browser: attempt 1 ${says}`);
      expect(run.out).toContain(
        "leaving out the mirror https://azure.archive.ubuntu.com/ubuntu/",
      );
      expect(run.out).toContain("install-browser: attempt 2 downloaded");
    },
  );

  it("leaves out the mirror apt tries first, whichever it is and wherever it stands", () => {
    const aws = "https://us-east-2.ec2.archive.ubuntu.com/ubuntu/\tpriority:1";
    const run = install([124, 0], [UBUNTU, SECURITY, aws]);
    expect(run.mirrors()).toStrictEqual([UBUNTU, SECURITY]);
  });

  it("fails after two attempts, installs nothing and says why", () => {
    const run = install([124, 124], [AZURE, UBUNTU]);
    expect(run.status).toBe(1);
    expect(run.calls).toStrictEqual([FIRST, SECOND]);
    expect(run.out).toMatch(/^::error::webkit's Ubuntu packages did not/mu);
  });

  it("never takes the last mirror away", () => {
    const run = install([124, 0], [UBUNTU]);
    expect(run.status).toBe(0);
    expect(run.mirrors()).toStrictEqual([UBUNTU]);
    expect(run.out).toContain("no other mirror");
  });

  it("tries again on a runner with no list of mirrors", () => {
    const run = install([124, 0]);
    expect(run.status).toBe(0);
    expect(run.calls).toStrictEqual([FIRST, SECOND, INSTALL]);
  });
});

describe("the workflows", () => {
  it("install a browser through the script, under a limit of ten minutes", () => {
    const folder = ".github/workflows";
    const steps = readdirSync(folder)
      .filter((file) => file.endsWith(".yml"))
      .flatMap((file) =>
        readFileSync(path.join(folder, file), "utf8").split(/^ {6}- /mu),
      )
      .filter((step) =>
        /^ *run: .*(?:playwright install|install-browser)/mu.test(step),
      );
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      expect(step).toMatch(
        /^ *run: scripts\/install-browser\.sh (?:chromium|webkit)$/mu,
      );
      expect(step).toContain("timeout-minutes: 10\n");
    }
  });
});
