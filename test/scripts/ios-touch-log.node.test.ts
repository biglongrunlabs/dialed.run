/**
 * `ios/scripts/touch-log` says when iOS's simulator lost a touch (design
 * 522). What it reads here was recorded from CI: a tap lost on 2026-12-29, a
 * swipe lost on 2026-12-30, and the healthy touches just before that one.
 *
 * In the `node` project because it runs a shell.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { newMachine } from "./ios-machine";

const WORKFLOW = ".github/workflows/ios.yml";
/**
When the tap and the swipe were lost, in seconds since 1970.
*/
const TAP_LOST = Date.UTC(2026, 11, 30, 5, 16, 50) / 1000;
const SWIPE_LOST = Date.UTC(2026, 11, 30, 12, 24, 13) / 1000;
const NONE_READ = "touches: the log has none, so a lost one cannot be told\n";

function recorded(name: "healthy" | "swipe" | "tap"): string {
  return readFileSync(`test/fixtures/ios-touches/${name}.ndjson`, "utf8");
}

function attached(sender: string): string {
  return JSON.stringify({
    timestamp: "2026-12-30 05:16:50.900000+0000",
    eventMessage: `digitizer attached (sender ${sender}) transport:Recap`,
  });
}

function lineOf(eventMessage: string): string {
  return JSON.stringify({
    timestamp: "2026-12-30 05:16:50.950000+0000",
    eventMessage,
  });
}

const REFUSED = lineOf("didn't see a previous touch down; skipping event");

/**
What it prints for a log and one test that began at `start` and took 20 s.
*/
function named(
  log: string,
  { start = 0, result = "Failed" }: { start?: number; result?: string } = {},
) {
  const machine = newMachine();
  const bundle = path.join(machine.directory, "Screens.xcresult");
  const file = path.join(machine.directory, "touches.ndjson");
  mkdirSync(bundle);
  writeFileSync(file, log);
  writeFileSync(
    path.join(bundle, "tests.json"),
    JSON.stringify({
      testNodes: [
        { nodeType: "Test Case", nodeIdentifier: "Tabs/testOne()", result },
      ],
    }),
  );
  writeFileSync(
    path.join(bundle, "test-details.json"),
    JSON.stringify({ startTime: start, durationInSeconds: 20 }),
  );
  return machine.script(machine.repo, "touch-log", "name", file, bundle);
}

describe("naming the touches the simulator lost", () => {
  it("names the failed test a tap was lost in", () => {
    const { status, out } = named(recorded("tap"), { start: TAP_LOST - 10 });
    expect(status).toBe(0);
    expect(out).toMatch(
      /^touches: Tabs\/testOne\(\) failed, and the simulator lost 1 of its touches \(\d\d:16:50, 7 events refused\)\ntouches: the simulator lost 1 of 1\n$/u,
    );
  });

  it("names one lost among healthy ones, a swipe", () => {
    const { out } = named(recorded("swipe"), { start: SWIPE_LOST - 10 });
    expect(out).toMatch(
      /lost 1 of its touches \(\d\d:24:13, 70 events refused\)\ntouches: the simulator lost 1 of 5\n$/u,
    );
  });

  it("counts healthy touches and names nothing", () => {
    expect(
      named(recorded("healthy"), { start: SWIPE_LOST - 10 }),
    ).toStrictEqual({ status: 0, out: "touches: the simulator lost 0 of 4\n" });
  });

  it.each([
    ["ended before it", { start: TAP_LOST - 21 }],
    ["began after it", { start: TAP_LOST + 1 }],
    ["passed", { start: TAP_LOST - 10, result: "Passed" }],
  ])("counts a lost touch, and does not name a test that %s", (_, test) => {
    expect(named(recorded("tap"), test).out).toBe(
      "touches: the simulator lost 1 of 1\n",
    );
  });

  it("counts one whose second set-up was logged before the first", () => {
    const log = [
      lineOf("*** unknown digitizer id:0x1a -- initializing now"),
      attached("1A"),
      REFUSED,
    ];
    expect(named(log.join("\n")).out).toBe(
      "touches: the simulator lost 1 of 1\n",
    );
  });

  it("counts one the simulator calls an unsupported service", () => {
    const log = [
      attached("1A"),
      lineOf("digitizer event for display <main> from unsupported service"),
      REFUSED,
    ];
    expect(named(log.join("\n")).out).toBe(
      "touches: the simulator lost 1 of 1\n",
    );
  });

  it("does not take half of the evidence for a loss", () => {
    const twice = lineOf("*** unknown digitizer id:0x1a -- initializing now");
    const log = [attached("1A"), REFUSED, twice, attached("1B"), REFUSED];
    expect(named(log.join("\n")).out).toBe(
      "touches: the simulator lost 0 of 2\n",
    );
  });

  it("says so when the log has no touches, or is cut short", () => {
    expect(named("").out).toBe(NONE_READ);
    expect(named(recorded("tap").slice(0, 300)).out).toBe(NONE_READ);
  });

  it("refuses a log or a result it cannot read", () => {
    const machine = newMachine();
    const file = path.join(machine.directory, "touches.ndjson");
    const name = (...args: string[]) =>
      machine.script(machine.repo, "touch-log", "name", ...args);
    expect(name(file, machine.directory).status).toBe(3);
    writeFileSync(file, "");
    expect(name(file, machine.directory).status).toBe(3);
    expect(name(file).status).toBe(3);
  });
});

describe("the iOS workflow", () => {
  it("keeps the log from before the first test, and reads it before the simulator goes", () => {
    const workflow = readFileSync(WORKFLOW, "utf8");
    const places = [
      "simctl bootstatus",
      "touch-log keep",
      "xcodebuild test-without-building",
      "touch-log name",
      "simctl delete",
    ].map((call) => workflow.indexOf(call));
    expect(places).not.toContain(-1);
    expect(places).toStrictEqual(places.toSorted((a, b) => a - b));
  });
});
