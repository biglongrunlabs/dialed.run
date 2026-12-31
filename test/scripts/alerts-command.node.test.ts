import process from "node:process";
import { inspect } from "node:util";

import { describe, expect, it } from "vitest";

import { CommandError, outputOf } from "../../scripts/alerts/command";

// Joined as it runs, so the command line itself never holds the text.
const PRINTS = `process.stdout.write(["already", "read"].join("-"));`;
const FAILS = `${PRINTS} process.stderr.write("page 2 failed"); process.exitCode = 1;`;

describe("a command the alerts script runs", () => {
  it("answers with what it printed", async () => {
    await expect(outputOf(process.execPath, ["-e", PRINTS])).resolves.toBe(
      "already-read",
    );
  });

  it("that fails partway says why, and nothing it had already printed", async () => {
    const [result] = await Promise.allSettled([
      outputOf(process.execPath, ["-e", FAILS]),
    ]);
    expect(result).toHaveProperty("reason", expect.any(CommandError));
    expect(result).toHaveProperty("reason.stderr", "page 2 failed");
    // What Node writes to the terminal for an error nobody caught.
    const printed = inspect(result, { depth: Infinity, showHidden: true });
    expect(printed).toContain("page 2 failed");
    expect(printed).not.toContain("already-read");
  });

  it("that cannot start is an error too", async () => {
    await expect(outputOf("no-such-command-here", [])).rejects.toThrow(
      "no-such-command-here",
    );
  });
});
