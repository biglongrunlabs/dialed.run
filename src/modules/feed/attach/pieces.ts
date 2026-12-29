/**
 * Change pieces: A2 reopened from a logged kit, and the save that makes the kit
 * hold what was picked.
 *
 * Nothing is recounted, because no count is stored: worn counts, the consensus
 * and "worn by N" are read from `outfit_entry_items` as they are asked. What is
 * stored is a PUBLIC kit's page at the edge, which is purged.
 */
import { and, eq, exists, inArray, sql } from "drizzle-orm";

import {
  outfitEntries,
  outfitEntryItems,
  wardrobeItems,
} from "../../../db/schema-core";
import { coreDb, primaryCoreDb, type PrimaryCoreDb } from "../../../env";
import { kitCacheTags, type PurgeTags } from "../../../lib/cache-tags";
import type { Audience, WritableAudience } from "../../../lib/contracts";
import { worldAudienceName } from "../../../lib/contracts";
import { guarded, runGuarded } from "../../../lib/sql/batch-guard";
import { columnWhere } from "../../../lib/sql/keyed-read";
import { selectOwnedRow } from "../../../lib/sql/owned";
import { changedSinceLoaded } from "../../../lib/seen-revision";
import { entryHalfStatement, type Conditions } from "../conditions";
import {
  audienceAsChosen,
  heldTo,
  kitRowsOf,
  ownEntry,
  UnusablePieceError,
} from "../entries";
import { ownRunConditions } from "./attach-context";
import { pickerGroups, type PickerGroup } from "./picker";

/**
 * A piece the kit holds now, and the flag it carries: what the save bar
 * names when it comes off ("Winter tights comes off, and its TOO MUCH flag
 * with it.").
 */
interface KitPiece {
  itemId: string;
  flag: "too_much" | "not_enough" | undefined;
}

export interface PiecesContext {
  entryId: string;
  /**
  The run's own conditions, which A2's filter matches on, or none.
  */
  conditions: Conditions | undefined;
  groups: PickerGroup[];
  pieces: KitPiece[];
  /**
  Who sees the kit: on a shared one, the save says runners see the change.
  */
  audience: Audience;
  /**
  The entry's revision as this read found it, which the save sends back as
  the state it saw (design 321).
  */
  revision: number;
}

/**
 * The runner's own entry, its run's conditions, the closet as A2 draws
 * it, and the pieces the kit holds. Nothing for an entry that is someone
 * else's or not there: scoped in SQL, the two read alike, as
 * `attach-context.ts`'s run does.
 */
export async function piecesContext(
  userId: string,
  entryId: string,
): Promise<PiecesContext | undefined> {
  const database = coreDb();
  const entry = await selectOwnedRow(database, outfitEntries, {
    id: entryId,
    userId,
  });
  if (entry === undefined) return undefined;
  const [rows, found] = await Promise.all([
    flagsOnKit(database, entryId),
    ownRunConditions(userId, entry.runId),
  ]);
  const conditions = found?.conditions;
  return {
    entryId: entry.id,
    conditions,
    groups: await pickerGroups(
      userId,
      conditions,
      rows.map((row) => row.itemId),
    ),
    pieces: rows.map((row) => ({
      itemId: row.itemId,
      flag: row.flag ?? undefined,
    })),
    audience: entry.audience,
    revision: entry.revision,
  };
}

/**
 * Each piece on the kit and its flag, in the order they were put on it, as
 * the kit's pages list them (`safety/rules/kit-pieces.ts`).
 */
function flagsOnKit(database: ReturnType<typeof coreDb>, entryId: string) {
  const onEntry = eq(outfitEntryItems.entryId, entryId);
  return database
    .select({ itemId: outfitEntryItems.itemId, flag: outfitEntryItems.flag })
    .from(outfitEntryItems)
    .where(onEntry)
    .orderBy(sql`${outfitEntryItems}.rowid`);
}

export interface ChangePiecesInput {
  userId: string;
  entryId: string;
  /**
  The kit as it is to be, whole: what is not in it comes off.
  */
  itemIds: readonly string[];
  /**
  The entry's revision the screen loaded (design 321).
  */
  seenRevision: number;
  /**
  Who sees the kit from now on, where the runner chose with the pieces (the
  app); left out, it stays as it is.
  */
  audience?: WritableAudience | undefined;
}

/**
 * Makes the kit hold `itemIds`, in one batch. A piece that stays keeps its row,
 * and so its flag and its place in the order; an added one comes with no flag.
 * Who sees the kit changes only if `audience` says; an unconfirmed runner's
 * stays private (D-50).
 *
 * Held to the revision the screen loaded (design 321): a late duplicate of an
 * older press, after the kit changed since, is refused and writes nothing. A
 * press whose list is the kit as it stands answers as saved, and so does a
 * copy of a press still landing.
 *
 * An added piece must be the runner's own and not retired; a retired one
 * already on the kit may stay, since staying is not joining.
 */
export async function changePieces(
  input: ChangePiecesInput,
  purge: PurgeTags,
): Promise<void> {
  const database = primaryCoreDb();
  const change = await changeFrom(database, input);
  const { added, removed, audience } = change;
  await requireJoinable(database, input.userId, added);
  // The same kit again: nothing to write, and nothing changed to purge.
  if (isNoChange(change)) return;

  // A changed kit is a new revision of the entry (design 321): a verdict
  // or a backlog row loaded over the old pieces is then refused, rather
  // than saved against pieces it never showed.
  const held = heldTo(input);
  const heldUpdate = database
    .update(outfitEntries)
    .set({ audience, revision: held.revision })
    .where(held.where);
  const saved = await runGuarded(database, [
    ...guarded(database, heldUpdate, "kit-revision"),
    ...(removed.length === 0
      ? []
      : [removedRows(database, input.entryId, removed)]),
    ...(added.length === 0 ? [] : [addedRows(database, input.entryId, added)]),
    // The audience into the run's copy (D-175), as the update left it.
    ...(audience === undefined
      ? []
      : [entryHalfStatement(database, input.entryId)]),
  ]);
  if (!saved.ok) {
    // Another press landed since the read. When it left the kit asked for,
    // as this press's own copy does, there is nothing to refuse.
    if (isNoChange(await changeFrom(database, input))) return;
    throw changedSinceLoaded();
  }
  // Design 163: a PUBLIC kit's page lists its pieces, and one leaving
  // PUBLIC or coming to it changes what its path answers.
  if ([change.current, audience].includes(worldAudienceName())) {
    purge(kitCacheTags(input.userId, input.entryId));
  }
}

interface KitChange {
  /**
  The pieces to add, once each however often the list names one.
  */
  readonly added: string[];
  readonly removed: string[];
  /**
  Who sees the kit as it stands.
  */
  readonly current: Audience;
  /**
  Who is to see it, as it may be stored; none when the press does not say.
  */
  readonly audience: WritableAudience | undefined;
}

/**
What makes the runner's own kit, as it stands, the one asked for.
*/
async function changeFrom(
  database: PrimaryCoreDb,
  { userId, entryId, itemIds, audience }: ChangePiecesInput,
): Promise<KitChange> {
  const entry = await ownEntry(
    database,
    entryId,
    userId,
    "cannot change another user's kit",
  );
  const pieces = await columnWhere(
    database,
    outfitEntryItems,
    outfitEntryItems.itemId,
    eq(outfitEntryItems.entryId, entryId),
  );
  const onKit = new Set(pieces);
  const wanted = new Set(itemIds);
  return {
    added: [...new Set(itemIds.filter((itemId) => !onKit.has(itemId)))],
    removed: pieces.filter((itemId) => !wanted.has(itemId)),
    current: entry.audience,
    audience:
      audience === undefined
        ? undefined
        : await audienceAsChosen(database, userId, audience),
  };
}

/**
Whether the kit is already as asked: its pieces, and who sees it if the press says.
*/
function isNoChange({ added, removed, current, audience }: KitChange) {
  const isAudienceKept = audience === undefined || audience === current;
  return isAudienceKept && added.length + removed.length === 0;
}

function removedRows(
  database: PrimaryCoreDb,
  entryId: string,
  itemIds: string[],
) {
  // in-list-bounded -- the pieces taken off one kit, at most MAX_KIT_ITEMS (feed/inputs.ts)
  const taken = inArray(outfitEntryItems.itemId, itemIds);
  return database
    .delete(outfitEntryItems)
    .where(and(eq(outfitEntryItems.entryId, entryId), taken));
}

/**
 * Refuses a piece that may not join a kit: someone else's, one that is
 * not there, or a retired one. Read before the batch, which cannot branch.
 * With nothing added, drizzle writes the empty list as `false`, so the read
 * matches nothing.
 */
async function requireJoinable(
  database: PrimaryCoreDb,
  userId: string,
  itemIds: readonly string[],
): Promise<void> {
  // in-list-bounded -- the pieces a kit gains, at most MAX_KIT_ITEMS (feed/inputs.ts)
  const ownedIds = inArray(wardrobeItems.id, [...itemIds]);
  const rows = await database
    .select({ id: wardrobeItems.id })
    .from(wardrobeItems)
    .where(
      and(
        ownedIds,
        eq(wardrobeItems.userId, userId),
        eq(wardrobeItems.retired, false),
      ),
    );
  const joinable = new Set(rows.map((row) => row.id));
  if (itemIds.some((itemId) => !joinable.has(itemId))) {
    throw new UnusablePieceError(
      "a kit may take only the runner's own pieces still in the closet",
    );
  }
}

/**
 * The added pieces' rows, held to the entry still being there when the
 * batch runs: an entry its runner deleted since the read gains no row
 * naming nothing (`kitRowsOf` leaves out a garment gone since, too).
 */
function addedRows(
  database: PrimaryCoreDb,
  entryId: string,
  itemIds: string[],
) {
  const entryIsThere = exists(
    database
      .select({ one: sql`1` })
      .from(outfitEntries)
      .where(eq(outfitEntries.id, entryId)),
  );
  return kitRowsOf(database, entryId, itemIds, entryIsThere);
}
