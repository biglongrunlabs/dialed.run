import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { brotliDecompressSync, inflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import openSource from "../../src/modules/account/open-source-list.json";

/**
 * What the app says of its fonts, pinned to the fonts (#1591).
 *
 * `/open-source` credits each family from `public/fonts/OFL.txt`'s header.
 * Each font file carries the same facts in its own `name` table, so a face
 * swapped for another maker's, or a credit edited alone, fails here. In
 * the node project because it reads files off disk and renders nothing.
 */
const SERVED = "public/fonts";
const CARDS = "src/modules/ops/public-web/og/fonts";
const LICENCE = "OFL.txt";

function fontsIn(folder: string): string[] {
  return readdirSync(folder)
    .filter((file) => file !== LICENCE)
    .map((file) => path.join(folder, file));
}

/**
 * A WOFF's `name` table: a 44-byte header, then 20 bytes a table, each
 * table deflated on its own when that made it smaller (WOFF 1.0 §4, §5).
 */
function woffNameTable(font: Buffer): Buffer {
  const count = font.readUInt16BE(12);
  for (let entry = 44; entry < 44 + count * 20; entry += 20) {
    if (font.toString("latin1", entry, entry + 4) !== "name") continue;
    const start = font.readUInt32BE(entry + 4);
    const stored = font.readUInt32BE(entry + 8);
    const table = font.subarray(start, start + stored);
    return stored < font.readUInt32BE(entry + 12) ? inflateSync(table) : table;
  }
  throw new Error("no name table");
}

// The WOFF2 table numbers this reads by (WOFF 2.0 §5.1's known tags).
const NAME = 5;
const GLYF = 10;
const LOCA = 11;
const OWN_TAG = 63;

/**
 * A WOFF2's `name` table: every table is in one Brotli stream, so its
 * place is the sum of the lengths before it (WOFF 2.0 §4.1, §5).
 */
function woff2NameTable(font: Buffer): Buffer {
  let at = 48;
  const readLength = () => {
    let length = 0;
    let byte: number;
    do {
      byte = font.readUInt8(at);
      at += 1;
      length = length * 128 + (byte % 128);
    } while (byte >= 128);
    return length;
  };
  let offset = 0;
  let name: { start: number; end: number } | undefined;
  const count = font.readUInt16BE(12);
  for (let index = 0; index < count; index += 1) {
    const flags = font.readUInt8(at);
    at += 1;
    const tag = flags % 64;
    const transform = Math.floor(flags / 64);
    if (tag === OWN_TAG) at += 4;
    const plain = readLength();
    // glyf and loca are transformed unless they say 3; the rest, unless 0.
    const isTransformed = transform !== (tag === GLYF || tag === LOCA ? 3 : 0);
    const length = isTransformed ? readLength() : plain;
    if (tag === NAME) name = { start: offset, end: offset + length };
    offset += length;
  }
  if (name === undefined) throw new Error("no name table");
  const tables = brotliDecompressSync(
    font.subarray(at, at + font.readUInt32BE(20)),
  );
  return tables.subarray(name.start, name.end);
}

// OpenType's name ids, and Windows' platform, whose strings are UTF-16.
const COPYRIGHT = 0;
const FAMILY = 1;
const LICENCE_URL = 14;
const WINDOWS = 3;

/**
A font file's own names, by OpenType name id.
*/
function namesIn(file: string): ReadonlyMap<number, string> {
  const font = readFileSync(file);
  const table =
    font.toString("latin1", 0, 4) === "wOF2"
      ? woff2NameTable(font)
      : woffNameTable(font);
  const strings = table.readUInt16BE(4);
  const names = new Map<number, string>();
  for (let index = 0; index < table.readUInt16BE(2); index += 1) {
    const record = 6 + index * 12;
    if (table.readUInt16BE(record) !== WINDOWS) continue;
    const start = strings + table.readUInt16BE(record + 10);
    const text = table.subarray(start, start + table.readUInt16BE(record + 8));
    names.set(
      table.readUInt16BE(record + 6),
      new TextDecoder("utf-16be").decode(text),
    );
  }
  return names;
}

/**
 * The credit for a family: the longest listed name it starts with, since a
 * file may add its weight ("Archivo SemiBold") and "Archivo Black" is a
 * family of its own.
 */
function creditFor(family: string) {
  return openSource.type
    .filter(({ name }) => family === name || family.startsWith(`${name} `))
    .toSorted((left, right) => right.name.length - left.name.length)[0];
}

describe("a font's credit", () => {
  it.each([...fontsIn(SERVED), ...fontsIn(CARDS)])(
    "%s is credited as the file credits itself",
    (file) => {
      const names = namesIn(file);
      const credit = creditFor(names.get(FAMILY) ?? "");
      const [, holder, project] =
        /^Copyright (.+?)(?: \((https:\/\/\S+)\)| All rights reserved\.)?$/u.exec(
          names.get(COPYRIGHT) ?? "",
        ) ?? [];
      expect(holder).toBeTruthy();
      expect(credit?.copyright.startsWith(String(holder))).toBe(true);
      // IBM's files name no address, so there is none to hold the credit to.
      expect(project ?? credit?.project).toBe(credit?.project);
      expect(credit?.licence).toBe("OFL-1.1");
      expect(names.get(LICENCE_URL)).toMatch(
        /^https?:\/\/scripts\.sil\.org\/OFL$/u,
      );
    },
  );

  it("credits no family that has no file", () => {
    const credited = fontsIn(SERVED).map(
      (file) => creditFor(namesIn(file).get(FAMILY) ?? "")?.name,
    );
    expect(new Set(credited)).toStrictEqual(
      new Set(openSource.type.map(({ name }) => name)),
    );
  });
});

describe("the two OFL.txt files", () => {
  it("say the same after the line that says which fonts each is beside", () => {
    const [served, cards] = [SERVED, CARDS].map((folder) =>
      readFileSync(path.join(folder, LICENCE), "utf8").split("\n").slice(1),
    );
    expect(cards).toStrictEqual(served);
  });
});
