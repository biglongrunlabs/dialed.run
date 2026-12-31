/**
 * **UI tests touch the app through page objects, and never wait blindly**
 * (design 394, TEST-04; `docs/ios/workplan/05-testing.md`, sections 5
 * and 9):
 *
 * - element queries live in `UITests/Support/`, where the page objects and
 *   the harness are;
 * - nothing sleeps;
 * - Apple's audit is asked for in `Support/Audit.swift` alone, which asks for
 *   contrast first;
 * - no static text or other element is tapped, so tappable text with no
 *   button trait is a failure and not a pass;
 * - every test plan has a time allowance;
 * - every state a test records has its transcript file.
 *
 * In the `node` project because it reads the files from disk.
 *
 * Read as text: no Swift parser is installed here. The test plans are parsed.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { IOS, swift, swiftFiles, walk, type SourceFile } from "./ios-source";
import { codeOnly, withoutComments } from "./source-text";

const UITESTS = `${IOS}/UITests`;
const SUPPORT = `${UITESTS}/Support/`;

const ELEMENT_QUERIES = [
  "buttons",
  "links",
  "switches",
  "cells",
  "textFields",
  "textViews",
  "secureTextFields",
  "searchFields",
  "tabBars",
  "navigationBars",
  "staticTexts",
  "otherElements",
  "images",
  "collectionViews",
  "tables",
  "scrollViews",
  "alerts",
  "sheets",
  "pickers",
  "datePickers",
  "menus",
  "segmentedControls",
  "sliders",
  "menuItems",
  "toggles",
  "descendants",
];
const QUERY = new RegExp(
  String.raw`\.(?:${ELEMENT_QUERIES.join("|")})\b|\.children\(`,
  "u",
);
const SLEEP = /\bu?sleep\(|\bTask\.sleep\b|\bThread\.sleep\b/u;
const APPLES_AUDIT = /\bperformAccessibilityAudit\b/u;
const AUDIT_FILE = `${SUPPORT}Audit.swift`;
const TEXT_QUERY = /\.(?:staticTexts|otherElements)\b/u;
const TAP = /\.(?:tap|doubleTap|press)\(/u;

/**
Whether a line taps what a text query found.
*/
function doesTapText(line: string): boolean {
  const at = line.search(TEXT_QUERY);
  return at !== -1 && TAP.test(line.slice(at));
}

function testProblems(file: SourceFile): readonly string[] {
  // A call chain broken over lines reads as one.
  const code = codeOnly(file.text)
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replaceAll("\n.", ".");
  return [
    ...(QUERY.test(code) && !file.path.startsWith(SUPPORT)
      ? [`${file.path} queries elements outside Support/`]
      : []),
    ...(SLEEP.test(code) ? [`${file.path} sleeps`] : []),
    ...(APPLES_AUDIT.test(code) && file.path !== AUDIT_FILE
      ? [`${file.path} asks for Apple's audit itself, not app.audit(for:)`]
      : []),
    ...(code.split("\n").some((line) => doesTapText(line))
      ? [`${file.path} taps a static text or other element`]
      : []),
  ];
}

/**
The plan whose tests may take longer (owner, 2026-12-29).
*/
const SCREENS_PLAN = "Screens.xctestplan";

function planSchema(seconds: number) {
  return z.object({
    defaultOptions: z.object({
      testTimeoutsEnabled: z.literal(true),
      defaultTestExecutionTimeAllowance: z.literal(seconds),
      maximumTestExecutionTimeAllowance: z.literal(300),
    }),
  });
}

/**
240 seconds for a screen test, and 120 for any other.
*/
function hasAllowance(file: string, plan: string): boolean {
  const seconds = path.basename(file) === SCREENS_PLAN ? 240 : 120;
  return planSchema(seconds).safeParse(JSON.parse(plan)).success;
}

/**
The transcript of each `checkScreen(…, state: "…")` in a test file: `Transcripts/<Suite>/<test>/<state>.txt`.
*/
function transcriptsOf(file: SourceFile): readonly string[] {
  const code = withoutComments(file.text);
  return code
    .split(/^(?=.*\bclass\s+\w+)/mu)
    .flatMap((suiteText) => {
      const suite = /\bclass\s+(\w+)/u.exec(suiteText)?.[1];
      return suite === undefined
        ? []
        : suiteText
            .split(/^(?=.*\bfunc\s+test\w+)/mu)
            .slice(1)
            .map((text) => ({ suite, text }));
    })
    .flatMap(({ suite, text }) => {
      const test = /\bfunc\s+(test\w+)/u.exec(text)?.[1] ?? "";
      const states = text.matchAll(
        /\bcheckScreen\([^)]*\bstate:\s*"([^"]+)"/gu,
      );
      return [...states].map((match) =>
        path.join(suite, test, `${match[1] ?? ""}.txt`),
      );
    });
}

function plan(defaultOptions: object): string {
  return JSON.stringify({ defaultOptions });
}

/**
A plan's file, with this default for each test.
*/
function allowing(seconds: number): string {
  return plan({
    testTimeoutsEnabled: true,
    defaultTestExecutionTimeAllowance: seconds,
    maximumTestExecutionTimeAllowance: 300,
  });
}

describe("the rules themselves", () => {
  const SCREEN_TEST = `${UITESTS}/Screens/FeedScreenTests.swift`;

  it.each([
    'app.buttons["Add"].tap()',
    "app\n      .cells\n      .firstMatch",
    "app.descendants(matching: .any)",
  ])("keeps an element query in Support/: %s", (code) => {
    expect(testProblems(swift(code, SCREEN_TEST))).toStrictEqual([
      `${SCREEN_TEST} queries elements outside Support/`,
    ]);
    expect(
      testProblems(swift(code, `${SUPPORT}Screens/FeedScreen.swift`)),
    ).toStrictEqual([]);
  });

  it.each([
    "sleep(1)",
    "usleep(100)",
    "try await Task.sleep(for: .seconds(1))",
  ])("refuses %s", (code) => {
    const planted = swift(code, `${SUPPORT}Settle.swift`);
    expect(testProblems(planted)).toStrictEqual([
      `${SUPPORT}Settle.swift sleeps`,
    ]);
  });

  it("keeps Apple's audit in one file", () => {
    const code = "try app.performAccessibilityAudit(for: .contrast)";
    expect(testProblems(swift(code, SCREEN_TEST))).toStrictEqual([
      `${SCREEN_TEST} asks for Apple's audit itself, not app.audit(for:)`,
    ]);
    expect(testProblems(swift(code, AUDIT_FILE))).toStrictEqual([]);
  });

  it("refuses a tap on text, even in a page object", () => {
    const file = `${SUPPORT}Screens/FeedScreen.swift`;
    const message = `${file} taps a static text or other element`;
    expect(
      testProblems(swift('app.staticTexts["Add"].tap()', file)),
    ).toStrictEqual([message]);
    expect(
      testProblems(swift("app.otherElements\n  .firstMatch\n  .tap()", file)),
    ).toStrictEqual([message]);
    expect(
      testProblems(swift('app.staticTexts["Add"].exists', file)),
    ).toStrictEqual([]);
  });

  it("accepts a test that goes through its page object", () => {
    const code =
      "let feed = FeedScreen(app)\nfeed.openFirstRun() // not app.cells\n";
    expect(testProblems(swift(code, SCREEN_TEST))).toStrictEqual([]);
  });

  it("refuses a plan with no allowance, or one switched off", () => {
    const allowance = {
      testTimeoutsEnabled: true,
      defaultTestExecutionTimeAllowance: 120,
      maximumTestExecutionTimeAllowance: 300,
    };
    const other = "Journeys.xctestplan";
    expect(hasAllowance(other, plan(allowance))).toBe(true);
    expect(hasAllowance(other, plan({}))).toBe(false);
    expect(
      hasAllowance(other, plan({ ...allowance, testTimeoutsEnabled: false })),
    ).toBe(false);
  });

  it("gives the screen tests 240 seconds, and no other plan", () => {
    const screens = `ios/UITests/TestPlans/${SCREENS_PLAN}`;
    expect(hasAllowance(screens, allowing(240))).toBe(true);
    expect(hasAllowance(screens, allowing(120))).toBe(false);
    expect(hasAllowance("Journeys.xctestplan", allowing(240))).toBe(false);
  });

  it("names the transcript of each state, by suite and test", () => {
    const code = [
      "final class FeedScreenTests: XCTestCase {",
      "  func testEmpty() {",
      '    checkScreen(app, .feed, state: "empty")',
      '    // checkScreen(app, .feed, state: "not this")',
      "  }",
      "  func testMore() {",
      '    checkScreen(app, .feed, state: "one-run")',
      '    checkScreen(app, .feed, state: "two-runs")',
      "  }",
      "}",
      "final class ClosetScreenTests: XCTestCase {",
      '  func testEmpty() { checkScreen(app, .closet, state: "empty") }',
      "}",
    ].join("\n");
    expect(transcriptsOf(swift(code))).toStrictEqual([
      "FeedScreenTests/testEmpty/empty.txt",
      "FeedScreenTests/testMore/one-run.txt",
      "FeedScreenTests/testMore/two-runs.txt",
      "ClosetScreenTests/testEmpty/empty.txt",
    ]);
  });
});

describe("ios/UITests", () => {
  const tests = swiftFiles(UITESTS).filter(
    (file) => !file.path.startsWith(`${UITESTS}/Scratch/`),
  );
  const plans = walk(UITESTS)
    .map((entry) => entry.path)
    .filter((file) => file.endsWith(".xctestplan"));

  it("has tests and plans to read", () => {
    expect(tests.length).toBeGreaterThan(0);
    expect(plans.length).toBeGreaterThan(0);
  });

  it("queries, waits and taps as the rules say", () => {
    expect(tests.flatMap((file) => testProblems(file))).toStrictEqual([]);
  });

  it("gives every plan a time allowance", () => {
    expect(
      plans.filter((file) => !hasAllowance(file, readFileSync(file, "utf8"))),
    ).toStrictEqual([]);
  });

  it("has the transcript of every state a test records", () => {
    const missing = tests
      .flatMap((file) => transcriptsOf(file))
      .filter((file) => !existsSync(path.join(UITESTS, "Transcripts", file)));
    expect(missing).toStrictEqual([]);
  });
});
