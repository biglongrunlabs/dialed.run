import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import {
  outfitEntries,
  outfitEntryItems,
  wardrobeItems,
} from "../../src/db/schema-core";
import { primaryCoreDb } from "../../src/env";
import { newUlid } from "../../src/lib/ids";
import { signedIn } from "../auth/app-sessions";
import {
  makeEntry,
  makeItem,
  makeRun,
  resetTables,
  revisionOf,
} from "../feed/helpers";
import { call, confirm } from "./helpers";

/**
 * `PUT /v1/kits/{kitId}/pieces` (design 434), through the real frame: a
 * kit's pieces changed, a repeat of a lost answer, and each refusal the
 * app acts on. What the change does to the kit's rows is
 * `test/feed/change-pieces.test.ts`'s.
 */
const db = primaryCoreDb();

beforeEach(resetTables);

const madeSchema = z.object({ data: z.object({ id: z.string().max(26) }) });

function change(
  bearer: string,
  kitId: string,
  body: {
    pieceIds: readonly string[];
    revision: number;
    visibility?: "private" | "shared" | "public";
  },
) {
  return call(`/v1/kits/${kitId}/pieces`, bearer, { method: "PUT", body });
}

/**
The kit's pieces, by id.
*/
async function piecesOn(kitId: string) {
  const rows = await db
    .select({ id: outfitEntryItems.itemId })
    .from(outfitEntryItems)
    .where(eq(outfitEntryItems.entryId, kitId))
    .orderBy(outfitEntryItems.itemId);
  return rows.map(({ id }) => id);
}

/**
A signed-in runner with a kit of two pieces on a run, and gloves that are not on it.
*/
async function kitted() {
  const { userId, bearer } = await signedIn();
  const runId = await makeRun({ userId });
  const tee = await makeItem({ userId, name: "Tee" });
  const shorts = await makeItem({ userId, name: "Shorts", category: "bottom" });
  const gloves = await makeItem({ userId, name: "Gloves", category: "gloves" });
  const kitId = await makeEntry({ userId, runId, itemIds: [tee, shorts] });
  return { userId, bearer, runId, kitId, tee, shorts, gloves };
}

async function audienceOf(kitId: string) {
  const [row] = await db
    .select({ audience: outfitEntries.audience })
    .from(outfitEntries)
    .where(eq(outfitEntries.id, kitId));
  return row?.audience;
}

function inIdOrder(...ids: string[]) {
  return ids.toSorted((a, b) => a.localeCompare(b));
}

function retire(itemId: string) {
  return db
    .update(wardrobeItems)
    .set({ retired: true })
    .where(eq(wardrobeItems.id, itemId));
}

describe("PUT /v1/kits/{kitId}/pieces", () => {
  it("makes the kit hold the pieces sent, and answers its id", async () => {
    const { bearer, kitId, tee, gloves } = await kitted();
    const answer = await change(bearer, kitId, {
      pieceIds: [tee, gloves],
      revision: 0,
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toStrictEqual({ data: { id: kitId } });
    expect(await piecesOn(kitId)).toStrictEqual(inIdOrder(tee, gloves));
    expect(await revisionOf(kitId)).toBe(1);
  });

  it("answers a repeat whose first answer was lost as saved, at the old revision, and changes nothing more", async () => {
    const { bearer, kitId, tee, gloves } = await kitted();
    const body = { pieceIds: [tee, gloves], revision: 0 };
    await change(bearer, kitId, body);
    const repeat = await change(bearer, kitId, body);
    expect(repeat.status).toBe(200);
    expect(repeat.body).toStrictEqual({ data: { id: kitId } });
    expect(await piecesOn(kitId)).toStrictEqual(inIdOrder(tee, gloves));
    expect(await revisionOf(kitId)).toBe(1);
  });

  it("refuses a revision the kit has moved on from, and changes nothing", async () => {
    const { bearer, kitId, tee, shorts, gloves } = await kitted();
    await change(bearer, kitId, { pieceIds: [gloves], revision: 0 });
    const stale = await change(bearer, kitId, {
      pieceIds: [tee, shorts],
      revision: 0,
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: "CONFLICT" });
    expect(await piecesOn(kitId)).toStrictEqual([gloves]);
    expect(await revisionOf(kitId)).toBe(1);
  });

  it("keeps the changed pieces when the attach that made the kit arrives again", async () => {
    const { userId, bearer } = await signedIn();
    const runId = await makeRun({ userId });
    const tee = await makeItem({ userId });
    const gloves = await makeItem({ userId });
    const attach = { key: newUlid(), body: { runId, pieceIds: [tee] } };
    const made = await call("/v1/kits", bearer, attach);
    const { id } = madeSchema.parse(made.body).data;
    await change(bearer, id, { pieceIds: [tee, gloves], revision: 0 });
    const late = await call("/v1/kits", bearer, attach);
    expect(late.status).toBe(201);
    expect(late.body).toStrictEqual(made.body);
    expect(await piecesOn(id)).toStrictEqual(inIdOrder(tee, gloves));
    expect(await revisionOf(id)).toBe(1);
  });

  it("refuses to add a piece that is retired, deleted or another runner's, alike", async () => {
    const { bearer, kitId, tee, shorts, gloves } = await kitted();
    const other = await signedIn();
    await retire(gloves);
    const answers: unknown[] = [];
    for (const piece of [
      gloves,
      newUlid(),
      await makeItem({ userId: other.userId }),
    ]) {
      const { status, body } = await change(bearer, kitId, {
        pieceIds: [tee, piece],
        revision: 0,
      });
      expect(status).toBe(409);
      expect(body).toMatchObject({ code: "CONFLICT" });
      answers.push(body);
    }
    expect(new Set(answers.map((body) => JSON.stringify(body))).size).toBe(1);
    expect(await piecesOn(kitId)).toStrictEqual(inIdOrder(tee, shorts));
    expect(await revisionOf(kitId)).toBe(0);
  });

  it("keeps a retired piece already on the kit when it is sent", async () => {
    const { bearer, kitId, tee, gloves } = await kitted();
    await retire(tee);
    const answer = await change(bearer, kitId, {
      pieceIds: [tee, gloves],
      revision: 0,
    });
    expect(answer.status).toBe(200);
    expect(await piecesOn(kitId)).toStrictEqual(inIdOrder(tee, gloves));
  });

  it("answers another runner's kit, and one taken back, as not there", async () => {
    const { kitId, tee, shorts } = await kitted();
    const other = await kitted();
    await db.delete(outfitEntries).where(eq(outfitEntries.id, other.kitId));
    for (const id of [kitId, other.kitId, newUlid()]) {
      const refused = await change(other.bearer, id, {
        pieceIds: [other.gloves],
        revision: 0,
      });
      expect(refused.status).toBe(404);
      expect(refused.body).toMatchObject({ code: "NOT_FOUND" });
    }
    expect(await piecesOn(kitId)).toStrictEqual(inIdOrder(tee, shorts));
  });

  it("changes who sees the kit when it is sent, and leaves it when it is not", async () => {
    const { userId, bearer, kitId, tee, gloves } = await kitted();
    await confirm(userId);
    await change(bearer, kitId, { pieceIds: [tee], revision: 0 });
    expect(await audienceOf(kitId)).toBe("runners");
    // The same pieces, seen by someone else, is a change.
    for (const [revision, visibility, audience] of [
      [1, "private", "private"],
      [2, "public", "world"],
      [3, "shared", "runners"],
    ] as const) {
      const body = { pieceIds: [tee], revision, visibility };
      const answer = await change(bearer, kitId, body);
      expect(answer.status).toBe(200);
      expect(await audienceOf(kitId)).toBe(audience);
      expect(await revisionOf(kitId)).toBe(revision + 1);
    }
    const both = { pieceIds: [gloves], revision: 4 };
    await change(bearer, kitId, { ...both, visibility: "private" });
    expect(await audienceOf(kitId)).toBe("private");
    expect(await piecesOn(kitId)).toStrictEqual([gloves]);
  });

  it("answers a repeat that says who sees the kit as saved, and refuses an old one that says otherwise", async () => {
    const { userId, bearer, kitId, tee } = await kitted();
    await confirm(userId);
    const body = { pieceIds: [tee], revision: 0 };
    await change(bearer, kitId, { ...body, visibility: "private" });
    const repeat = await change(bearer, kitId, {
      ...body,
      visibility: "private",
    });
    expect(repeat.status).toBe(200);
    const wider = await change(bearer, kitId, {
      ...body,
      visibility: "shared",
    });
    expect(wider.status).toBe(409);
    expect(wider.body).toMatchObject({ code: "CONFLICT" });
    expect(await audienceOf(kitId)).toBe("private");
    expect(await revisionOf(kitId)).toBe(1);
  });

  it("keeps an unconfirmed runner's kit private, and a second ask to share it is no change", async () => {
    const { bearer, kitId, tee } = await kitted();
    const body = {
      pieceIds: [tee],
      revision: 0,
      visibility: "shared",
    } as const;
    for (const attempt of ["first", "repeat"]) {
      const answer = await change(bearer, kitId, body);
      expect(answer.status, attempt).toBe(200);
      expect(await audienceOf(kitId)).toBe("private");
      expect(await revisionOf(kitId)).toBe(1);
    }
  });

  it("refuses a kit of no pieces, and one of more than a kit holds", async () => {
    const { bearer, kitId, tee, shorts } = await kitted();
    const many = Array.from({ length: 41 }, () => newUlid());
    for (const pieceIds of [[], many]) {
      const refused = await change(bearer, kitId, { pieceIds, revision: 0 });
      expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({
        code: "INVALID_REQUEST",
        issues: [{ path: ["pieceIds"] }],
      });
    }
    expect(await piecesOn(kitId)).toStrictEqual(inIdOrder(tee, shorts));
  });
});
