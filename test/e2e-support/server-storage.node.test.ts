/**
 * `e2e/support/server-storage.ts` sends the browser specs' statements
 * through the server under test (#2437, design 501). `asQuery` is the part
 * with rules of its own: the server's door binds text and nothing else.
 * The rest is held against the real server by `e2e/support/local-db.spec.ts`.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { asQuery } from "../../e2e/support/server-storage";

describe("asQuery", () => {
  it("leaves text bound, in order", () => {
    expect(asQuery("select ?, ?", ["it's", "b"])).toEqual({
      sql: "select ?, ?",
      params: ["it's", "b"],
    });
  });

  it.each([
    ["a whole number as the REAL D1 binds", 5, "(5.0)"],
    ["a negative number, so `-?` is no comment", -2, "(-2.0)"],
    ["a fraction", 1.5, "(1.5)"],
    ["a number in exponent form", 1e21, "(1e+21)"],
    ["true", true, "(1.0)"],
    ["false", false, "(0.0)"],
    ["null", JSON.parse("null"), "NULL"],
    ["bytes", new Uint8Array([1, 255]), "X'01ff'"],
    ["part of a buffer", new Uint8Array([9, 1, 9]).subarray(1, 2), "X'01'"],
    ["a whole buffer", new Uint8Array([1, 2]).buffer, "X'0102'"],
  ])("writes %s into the statement", (_kind, value, written) => {
    expect(asQuery("select ? where a = ?", [value, "x"])).toEqual({
      sql: `select ${written} where a = ?`,
      params: ["x"],
    });
  });

  it("reads no parameter inside a string, a name or a comment", () => {
    const sql =
      "select 'it''s ?', \"a?\", `b?` /* ? */ -- ?\nfrom t where c = ?";
    expect(asQuery(sql, [1]).sql).toBe(sql.replace(/\?$/u, "(1.0)"));
  });

  it("refuses what it would bind wrongly", () => {
    expect(() => asQuery("select ?, ?", ["a"])).toThrow("too few values");
    expect(() => asQuery("select ?", ["a", "b"])).toThrow("too many values");
    expect(() => asQuery("select ?1", ["a"])).toThrow("numbered parameter ?1");
    expect(() => asQuery("select ?", [undefined])).toThrow(TypeError);
    expect(() => asQuery("select ?", [NaN])).toThrow(TypeError);
  });
});

/**
 * The two helpers that open the files themselves when no server is running.
 * Under Playwright neither does; a third would bring the lock back.
 */
const OPENERS = ["support/local-db.ts", "support/media.ts"];

it("nothing else in e2e/ opens the server's storage beside it", () => {
  const e2e = path.resolve(import.meta.dirname, "../../e2e");
  const openers = readdirSync(e2e, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) =>
      /getPlatformProxy<|new Miniflare/u.test(readFileSync(file, "utf8")),
    )
    .map((file) => path.relative(e2e, file).split(path.sep).join("/"))
    .filter((file) => !file.startsWith("scratch/"));
  expect(openers.toSorted((a, b) => a.localeCompare(b))).toEqual(OPENERS);
});
