import { coerce, lt, minVersion } from "semver";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import dependabotSource from "../../.github/dependabot.yml?raw";
import manifestSource from "../../package.json?raw";

/**
 * A version Dependabot is told to skip is skipped until someone deletes the
 * entry, and nothing else says it is there. So each entry names the first
 * version it holds back, a major or a minor, and the issue that ends it, as
 * `# 81: why. #2191` or `# 1.3: why. #2369`, and fails here once
 * package.json has reached that version.
 *
 * Read as text: the comment above an entry is what is checked, and a YAML
 * file's data leaves its comments out.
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
  const held = coerce(
    /^(?<version>\d+(?:\.\d+)?): .*#\d+$/u.exec(comment)?.groups?.version,
  );
  if (held === null) {
    return `${name}: its comment is not "<version>: why. #<issue>"`;
  }
  const range = versions[name];
  if (range === undefined) return `${name}: not in package.json`;
  const current = minVersion(range);
  return current !== null && lt(current, held)
    ? undefined
    : `${name}: package.json is on ${range}, so delete the entry`;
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

describe("Dependabot's ignored versions", () => {
  it("each name the version held and its issue, and are not yet reached", () => {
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
    ["4", "^3.9.0", []],
    [
      "4",
      "^4.0.0",
      ["leaf-lib: package.json is on ^4.0.0, so delete the entry"],
    ],
    ["4", "5.1.0", ["leaf-lib: package.json is on 5.1.0, so delete the entry"]],
    ["1.3", "^1.2.9", []],
    [
      "1.3",
      "^1.3.0",
      ["leaf-lib: package.json is on ^1.3.0, so delete the entry"],
    ],
    [
      "1.3",
      "2.0.0",
      ["leaf-lib: package.json is on 2.0.0, so delete the entry"],
    ],
  ])("judges %s held against %s", (held, range, expected) => {
    const ignore = { name: "leaf-lib", comment: `${held}: why. #12` };
    expect(problems([ignore], { "leaf-lib": range })).toStrictEqual(expected);
  });

  it.each(["", "4: why, with no issue", "why. #12"])(
    "refuses the comment %j",
    (comment) => {
      expect(
        problems([{ name: "leaf-lib", comment }], { "leaf-lib": "3.0.0" }),
      ).toStrictEqual([
        'leaf-lib: its comment is not "<version>: why. #<issue>"',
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
