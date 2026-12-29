/**
 * Every function that writes `outfit_entry_items`, run in every gap of
 * every other (#1595, design 502).
 */
import { vi } from "vitest";

import {
  entryTags,
  outfitEntries,
  outfitEntryItems,
  runConditions,
  runs,
  wardrobeItems,
} from "../../src/db/schema-core";
import { newUlid } from "../../src/lib/ids";
import { deleteItem } from "../../src/modules/closet/service";
import { changePieces } from "../../src/modules/feed/attach/pieces";
import {
  attachKit,
  submitVerdict,
} from "../../src/modules/feed/entries/entries";
import { retractEntry } from "../../src/modules/feed/entries/retract";
import { makeEntry, makeItem, makeRun, revisionOf } from "../feed/helpers";
import { noPurge } from "../purge-spy";
import { describeWriters, type RegisteredWriter } from "./registry";
import { db, gatesOf, leftIn, NOW, onlyRunner, rethrow } from "./world";

const ROWS_OF_A_KIT = "feed/entries/entries.ts kitRowsOf";

interface World {
  readonly sessionId: string;
  readonly runId: string;
  readonly entryId: string;
  readonly jacket: string;
  readonly gloves: string;
  /**
  What Change pieces makes the kit: whichever of the two it does not hold.
  */
  readonly other: string;
  readonly seenRevision: number;
  readonly names: Readonly<Record<string, string>>;
}

/**
A runner's press, for the runner the app's gate lets in.
*/
function pressed(
  act: (userId: string, world: World) => Promise<unknown>,
): RegisteredWriter<World>["prepare"] {
  return (world) =>
    Promise.resolve(async () =>
      act(await gatesOf(world.sessionId).requireUserId(), world),
    );
}

const WRITERS: readonly RegisteredWriter<World>[] = [
  {
    name: "the runner logs a kit",
    sites: [ROWS_OF_A_KIT],
    prepare: pressed((userId, { runId, jacket, gloves }) =>
      attachKit({
        userId,
        runId,
        itemIds: [jacket, gloves],
        idempotencyKey: newUlid(),
      }),
    ),
  },
  {
    name: "the runner changes the kit's piece",
    sites: ["feed/attach/pieces.ts removedRows", ROWS_OF_A_KIT],
    prepare: pressed((userId, { entryId, other, seenRevision }) =>
      changePieces(
        { userId, entryId, itemIds: [other], seenRevision },
        noPurge,
      ),
    ),
  },
  {
    name: "the runner saves a verdict",
    sites: ["feed/entries/entries.ts submitVerdict"],
    prepare: pressed((userId, { entryId, jacket, gloves, seenRevision }) =>
      submitVerdict(
        {
          userId,
          entryId,
          verdict: 1,
          audience: "runners",
          tags: ["chafed"],
          itemFlags: [
            { itemId: jacket, flag: "too_much" },
            { itemId: gloves, flag: "too_much" },
          ],
          seenRevision,
        },
        noPurge,
      ),
    ),
  },
  {
    name: "the runner deletes the jacket",
    sites: ["closet/service.ts deleteItem"],
    prepare: pressed((userId, { jacket }) => deleteItem(db, userId, jacket)),
  },
  {
    name: "the runner deletes the kit",
    sites: ["feed/entries/retract.ts entryStatements"],
    prepare: pressed((userId, { entryId }) =>
      retractEntry(db, userId, entryId, rethrow, noPurge),
    ),
  },
];

type Start = "no kit" | "a jacket" | "gloves";

const STARTS: readonly Start[] = ["no kit", "a jacket", "gloves"];

async function seed(start: Start): Promise<World> {
  const { userId, sessionId } = await onlyRunner([
    entryTags,
    outfitEntryItems,
    outfitEntries,
    runConditions,
    runs,
    wardrobeItems,
  ]);
  const runId = await makeRun({ userId });
  const jacket = await makeItem({ userId, name: "Jacket" });
  const gloves = await makeItem({ userId, name: "Gloves" });
  const worn = start === "a jacket" ? jacket : gloves;
  // With no kit, a page left open holds the id of one that is gone.
  const entryId =
    start === "no kit"
      ? newUlid()
      : await makeEntry({ userId, runId, itemIds: [worn] });
  const seenRevision = await revisionOf(entryId);
  vi.setSystemTime(NOW * 1000);
  return {
    sessionId,
    runId,
    entryId,
    jacket,
    gloves,
    other: worn === jacket ? gloves : jacket,
    seenRevision,
    names: {
      RUNNER: userId,
      RUN: runId,
      ENTRY: entryId,
      JACKET: jacket,
      GLOVES: gloves,
    },
  };
}

describeWriters("outfitEntryItems", {
  writers: WRITERS,
  starts: STARTS,
  seed,
  stateOf: ({ names }) =>
    leftIn(
      [
        outfitEntryItems,
        outfitEntries,
        entryTags,
        runConditions,
        runs,
        wardrobeItems,
      ],
      names,
    ),
  rows: () => db.select().from(outfitEntryItems),
});
