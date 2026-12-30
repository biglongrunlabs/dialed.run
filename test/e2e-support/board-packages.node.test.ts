/**
 * The packages that answer for a board's CDN files (#2438,
 * `e2e/support/board-packages.ts`) are the ones `design/support.js` asks
 * for: each address it names has an installed file, whose hash is the one
 * the script pins. A re-imported design that moves React fails here, by
 * name, before any board does.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { boardFile } from "../../e2e/support/board-packages";

/**
Each `var X_URL = "…"; var X_SRI = "…";` pair of the script.
*/
const PINNED = /_URL = "(https:[^"]+)";\s+var \w+_SRI = "([^"]+)"/gu;

function pinned(): { url: string; hash: string }[] {
  return Array.from(
    readFileSync("design/support.js", "utf8").matchAll(PINNED),
    ([, url = "", hash = ""]) => ({ url, hash }),
  );
}

function hashOf(file: string): string {
  return `sha384-${createHash("sha384").update(readFileSync(file)).digest("base64")}`;
}

describe("boardFile", () => {
  it("holds every file the boards load, at the hash they pin", () => {
    const files = pinned();
    expect(files.map(({ url }) => new URL(url).host)).toEqual([
      "unpkg.com",
      "unpkg.com",
      "unpkg.com",
    ]);
    expect(
      files.map(({ url }) => ({ url, hash: hashOf(boardFile(url) ?? "") })),
    ).toEqual(files);
  });

  it("answers no other address", () => {
    expect(
      boardFile("https://unpkg.com/react@19.0.0/index.js"),
    ).toBeUndefined();
  });
});
