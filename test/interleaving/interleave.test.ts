import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { env, primaryCoreDb } from "../../src/env";
import { gapsIn, interleave, type Bench, type Writer } from "./interleave";

/**
 * The harness itself, on a table of its own: it must find a lost update,
 * and find nothing where the write is held to what was read.
 */
const db = primaryCoreDb();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

const bench: Bench<undefined> = {
  reset: async () => {
    await db.run(sql`create table if not exists interleave_probe (n integer)`);
    await db.batch([
      db.run(sql`delete from interleave_probe`),
      db.run(sql`insert into interleave_probe values (1)`),
    ]);
  },
  stateOf: async () => String(await stored()),
};

async function stored(): Promise<number> {
  const [row] = await db.all<{ n: number }>(
    sql`select n from interleave_probe`,
  );
  return row?.n ?? 0;
}

function writer(name: string, act: () => Promise<unknown>): Writer<undefined> {
  return { name, prepare: () => Promise.resolve(act) };
}

const doubled = writer("doubles it", () =>
  db.run(sql`update interleave_probe set n = n * 2`),
);

const addsToRead = writer("adds one to what it read", async () => {
  const n = await stored();
  await db.run(sql`update interleave_probe set n = ${n + 1}`);
});

const addsToReadInBatch = writer("the same, batched", async () => {
  const n = await stored();
  const core = env.DIALED_CORE;
  await core.batch([
    core.prepare("select 1"),
    core.prepare("update interleave_probe set n = ?").bind(n + 1),
  ]);
});

it.each([addsToRead, addsToReadInBatch])(
  "finds a lost update: $name",
  async (first) => {
    // 1 doubled then added to is 3, added to then doubled is 4.
    expect(await interleave(bench, first, doubled)).toEqual({
      gaps: 1,
      misses: [{ gap: 1, left: "2", allowed: ["4", "3"] }],
    });
  },
);

it("tries every write of a writer that sends two", async () => {
  const twice = writer("adds one, twice", async () => {
    await db.run(sql`update interleave_probe set n = n + 1`);
    await db.run(sql`update interleave_probe set n = n + 1`);
  });
  // Between the two is (1 + 1) * 2 + 1.
  expect(await interleave(bench, twice, doubled)).toEqual({
    gaps: 2,
    misses: [{ gap: 2, left: "5", allowed: ["6", "4"] }],
  });
});

it("counts a gap for each write or writing batch, and none for a read", async () => {
  await bench.reset();
  const add = sql`update interleave_probe set n = n + 1`;
  expect(await gapsIn(stored)).toBe(0);
  expect(await gapsIn(() => db.run(add))).toBe(1);
  expect(
    await gapsIn(async () => {
      await db.run(add);
      await db.batch([db.run(add), db.run(add)]);
    }),
  ).toBe(2);
});

it("holds a refused writer to having written nothing", async () => {
  const held = writer("adds one while it is what it read", async () => {
    const n = await stored();
    const { meta } = await db.run(
      sql`update interleave_probe set n = ${n + 1} where n = ${n}`,
    );
    if (meta.changes === 0) {
      throw new Error("This changed since the page loaded.");
    }
  });
  expect(await interleave(bench, held, doubled)).toEqual({
    gaps: 1,
    misses: [],
  });
});

it("reports an error that is no refusal", async () => {
  const broken = writer("breaks", () => Promise.reject(new Error("broken")));
  await expect(interleave(bench, broken, doubled)).rejects.toThrow("broken");
});
