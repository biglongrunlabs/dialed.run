import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  didLand,
  gapsIn,
  interleave,
  type Miss,
  type Writer,
} from "./interleave";

/**
 * A table's registry (#1595, design 502): every writer of the table, tried
 * in every gap of every other and of a second copy of itself, from each
 * start.
 */
export interface RegisteredWriter<World> extends Writer<World> {
  /**
  Where its writes to the table are: the file, and the function.
  */
  readonly sites: readonly `${string} ${string}`[];
}

interface Registry<World, Start extends string> {
  readonly writers: readonly RegisteredWriter<World>[];
  readonly starts: readonly Start[];
  readonly seed: (start: Start) => Promise<World>;
  /**
  What the writers leave, as `Bench.stateOf` has it.
  */
  readonly stateOf: (world: World) => Promise<string>;
  /**
  The table's own rows.
  */
  readonly rows: () => PromiseLike<readonly unknown[]>;
  /**
  Pairs that never run at the same time, by name, either way round.
  */
  readonly apart?: readonly (readonly [string, string])[];
  /**
   * Pairs that leave what neither order does, by the test's name, and just
   * what each leaves: a fault the app still has, or a result that is right
   * all the same, as the line above it says. Any other result fails its
   * test, a fix among them, and its line here goes.
   */
  readonly known?: Readonly<
    Record<string, readonly Pick<Miss, "gap" | "left">[]>
  >;
}

const SOURCES: Record<string, string> = import.meta.glob(
  "../../src/modules/**/*.ts",
  { query: "?raw", import: "default", eager: true },
);

/**
The account purge names most of its tables in a list, a line each.
*/
const PURGE = "account/purge/purge.ts";

/**
 * The functions that write `table`: by the builder's three verbs, the held
 * delete, a claim (`didClaim`), or the account purge's lists, bare or paired
 * with the owner's column. A file may give the table a shorter name first.
 */
function sitesOf(table: string): Set<string> {
  const listed = String.raw`^ {4}\[?${table},|= \[[^\]]*\b${table}\b[^\]]*\] as const`;
  const sites = Object.entries(SOURCES).flatMap(([path, source]) => {
    const file = path.replace("../../src/modules/", "");
    const renamed = source.matchAll(
      new RegExp(String.raw`\bconst (\w+) = ${table};`, "gu"),
    );
    const names = [table, ...Array.from(renamed, ([, name]) => name)].join("|");
    const write = String.raw`(?:\.(?:insert|update|delete)\(|(?:heldDelete|didClaim)\(\s*\w+,)\s*(?:${names})\s*[,)]`;
    const written = file === PURGE ? `${write}|${listed}` : write;
    return Array.from(
      source.matchAll(new RegExp(written, "gmu")),
      ({ index }) => {
        const declared = source
          .slice(0, index)
          .matchAll(/^(?:export )?(?:async )?function (\w+)/gmu);
        return `${file} ${[...declared].at(-1)?.[1] ?? "?"}`;
      },
    );
  });
  return new Set(sites);
}

/**
 * The tests of one table, named as the schema's constant names it. Two of
 * them keep the registry honest: a function that writes the table and has
 * no row fails, and so does a writer that never changes the table, or
 * changes it where the harness finds no gap. Either would pass every pair
 * by trying nothing.
 */
export function describeWriters<World, Start extends string>(
  table: string,
  registry: Registry<World, Start>,
): void {
  const { writers, starts, seed, stateOf, rows } = registry;
  const { apart = [], known = {} } = registry;
  const every = starts.flatMap((start) =>
    writers.flatMap((first) =>
      writers.map((second) => ({
        name: `${start}: ${first.name}, while ${second.name}`,
        start,
        first,
        second,
      })),
    ),
  );
  const tried = every.filter(({ first, second }) =>
    apart.every(
      (pair) =>
        !(pair.includes(first.name) && pair.includes(second.name)) ||
        first === second,
    ),
  );
  const faults = tried.filter(({ name }) => Object.hasOwn(known, name));

  async function missesOf({ start, first, second }: (typeof tried)[number]) {
    const bench = { reset: () => seed(start), stateOf };
    const { misses } = await interleave(bench, first, second);
    return misses;
  }

  describe(`${table}, one writer in another's gap`, () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it.each(tried.filter((pair) => !faults.includes(pair)))(
      "$name",
      async (pair) => {
        expect(await missesOf(pair)).toEqual([]);
      },
    );

    it.each(faults)("leaves just what it names, $name", async (pair) => {
      const misses = await missesOf(pair);
      expect(misses.map(({ gap, left }) => ({ gap, left }))).toEqual(
        known[pair.name],
      );
    });

    it("has a pair for each result it names", () => {
      expect(new Set(faults.map(({ name }) => name))).toEqual(
        new Set(Object.keys(known)),
      );
    });

    it.each(writers)(
      "$name changes the table from some start, through a gap",
      async (writer) => {
        const gapsWhereChanged: number[] = [];
        for (const start of starts) {
          const press = await writer.prepare(await seed(start));
          const before = JSON.stringify(await rows());
          const gaps = await gapsIn(() => didLand(press));
          if (before !== JSON.stringify(await rows())) {
            gapsWhereChanged.push(gaps);
          }
        }
        expect(gapsWhereChanged).not.toEqual([]);
        expect(gapsWhereChanged).not.toContain(0);
      },
    );

    it("has a row for every function that writes the table", () => {
      expect(sitesOf(table)).toEqual(
        new Set<string>(writers.flatMap(({ sites }) => sites)),
      );
    });
  });
}
