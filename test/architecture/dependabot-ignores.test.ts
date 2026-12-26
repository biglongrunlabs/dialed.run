import { minVersion } from "semver";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import dependabotSource from "../../.github/dependabot.yml?raw";
import manifestSource from "../../package.json?raw";

/**
 * A major Dependabot is told to skip is skipped until someone deletes the
 * entry, and nothing else says it is there. So each entry names the major
 * it holds back and the issue that ends it, as `# 81: why. #2191`, and
 * fails here once package.json has reached that major.
 */

/**
Ignored for good, not until an issue is done: its comment says why.
*/
const STANDING: ReadonlySet<string> = new Set(["@types/node"]);

const manifestSchema = z.looseObject({
  dependencies: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

interface Ignore {
  readonly name: string;
  /**
  The comment paragraph right above the entry, as one line.
  */
  readonly comment: string;
}

/**
The entries of every `ignore:` list, with the comment above each.
*/
function ignoresIn(source: string): Ignore[] {
  const ignores: Ignore[] = [];
  let comment: string[] = [];
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    const name = /^- dependency-name: "(?<name>[^"]+)"$/u.exec(line)?.groups
      ?.name;
    if (name !== undefined) ignores.push({ name, comment: comment.join(" ") });
    // A bare `#` ends a paragraph, as any line that is not a comment does.
    comment = /^# ./u.test(line) ? [...comment, line.slice(2)] : [];
  }
  return ignores;
}

function problemWith(
  { name, comment }: Ignore,
  versions: Readonly<Record<string, string>>,
): string | undefined {
  if (STANDING.has(name)) return undefined;
  const held = /^(?<major>\d+): .*#\d+$/u.exec(comment)?.groups?.major;
  if (held === undefined) {
    return `${name}: its comment is not "<major>: why. #<issue>"`;
  }
  const range = versions[name];
  if (range === undefined) return `${name}: not in package.json`;
  const major = minVersion(range)?.major ?? 0;
  return major < Number(held)
    ? undefined
    : `${name}: package.json is on ${String(major)}, so delete the entry`;
}

function problems(
  ignores: readonly Ignore[],
  versions: Readonly<Record<string, string>>,
): string[] {
  return ignores
    .map((ignore) => problemWith(ignore, versions))
    .filter((problem) => problem !== undefined);
}

const HELD = `
    ignore:
      # A note on them all.
      #
      # 4: a reason that
      # takes two lines. #12
      - dependency-name: "leaf-lib"
        update-types: ["version-update:semver-major"]
      - dependency-name: "bare-lib"
`;

describe("Dependabot's ignored majors", () => {
  it("each name the major held and its issue, and are not yet reached", () => {
    const ignores = ignoresIn(dependabotSource);
    const { dependencies, devDependencies } = manifestSchema.parse(
      JSON.parse(manifestSource),
    );

    expect(ignores.map(({ name }) => name)).toContain("@types/node");
    expect(
      problems(ignores, { ...dependencies, ...devDependencies }),
    ).toStrictEqual([]);
  });

  it("reads each entry with the paragraph right above it", () => {
    expect(ignoresIn(HELD)).toStrictEqual([
      { name: "leaf-lib", comment: "4: a reason that takes two lines. #12" },
      { name: "bare-lib", comment: "" },
    ]);
  });

  it.each([
    ["^3.9.0", []],
    ["^4.0.0", ["leaf-lib: package.json is on 4, so delete the entry"]],
    ["5.1.0", ["leaf-lib: package.json is on 5, so delete the entry"]],
  ])("judges major 4 held against %s", (range, expected) => {
    const ignore = { name: "leaf-lib", comment: "4: why. #12" };
    expect(problems([ignore], { "leaf-lib": range })).toStrictEqual(expected);
  });

  it.each(["", "4: why, with no issue", "why. #12"])(
    "refuses the comment %j",
    (comment) => {
      expect(
        problems([{ name: "leaf-lib", comment }], { "leaf-lib": "3.0.0" }),
      ).toStrictEqual([
        'leaf-lib: its comment is not "<major>: why. #<issue>"',
      ]);
    },
  );

  it("refuses an entry for a package we no longer have", () => {
    const ignore = { name: "leaf-lib", comment: "4: why. #12" };
    expect(problems([ignore], {})).toStrictEqual([
      "leaf-lib: not in package.json",
    ]);
  });
});
