import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import {
  follows,
  outfitEntries,
  outfitEntryItems,
  userProfiles,
  wardrobeItems,
} from "../../src/db/schema-core";
import { primaryCoreDb } from "../../src/env";
import { kitSchemas } from "../../src/lib/contracts/api-v1/kits";
import { newUlid } from "../../src/lib/ids";
import { addKit } from "../../src/modules/api/kits";
import { signedIn } from "../auth/app-sessions";
import {
  makeEntry,
  makeItem,
  makeManualBand,
  makeObservation,
  makeRun,
  NOW,
  resetTables,
} from "../feed/helpers";
import { answeredBy, bodyOf, call, confirm } from "./helpers";

/**
 * Putting a kit on a run (design 383 §A), through the real frame: what
 * the picker offers, what is suggested, and the attach with its repeats.
 */
const db = primaryCoreDb();

// One reading per place and hour: each test puts its own there.
beforeEach(resetTables);

const madeSchema = z.object({ data: z.object({ id: z.string().max(26) }) });

/**
A place no other test's observation is at.
*/
const place = { lat: 61.21, lng: -149.9 };

const READING = {
  tempC: 5,
  feelsLikeC: 3,
  precipMm: 1,
  windKph: 10,
  condition: "clear",
  source: "visualcrossing",
  span: { minTempC: 5, maxTempC: 5, minFeelsLikeC: 3, maxFeelsLikeC: 3 },
};

/**
A run the weather knows, in a zone of its own.
*/
async function weatheredRun(userId: string, startedAt: number) {
  await makeObservation({
    ...place,
    startedAt,
    tempC: 5,
    feelsLikeC: 3,
    precipMm: 1,
    timeZone: "America/Anchorage",
  });
  return makeRun({ userId, ...place, startedAt, durationS: 60 });
}

function kitsOn(runId: string) {
  return db
    .select({ id: outfitEntries.id })
    .from(outfitEntries)
    .where(eq(outfitEntries.runId, runId));
}

function piecesOn(kitId: string) {
  return db
    .select({ id: outfitEntryItems.itemId })
    .from(outfitEntryItems)
    .where(eq(outfitEntryItems.entryId, kitId));
}

async function audiencesOn(runId: string) {
  const rows = await db
    .select({ audience: outfitEntries.audience })
    .from(outfitEntries)
    .where(eq(outfitEntries.runId, runId));
  return rows.map(({ audience }) => audience);
}

function attach(bearer: string, body: unknown, key = newUlid()) {
  return call("/v1/kits", bearer, { body, key });
}

describe("GET /v1/runs/{runId}/kit-options", () => {
  it("offers the closet against the run's conditions", async () => {
    const { userId, bearer } = await signedIn();
    const runId = await weatheredRun(userId, NOW);
    const shell = await makeItem({
      userId,
      name: "Houdini",
      layer: "outer",
      type: "jacket",
    });
    const version = newUlid();
    await db
      .update(wardrobeItems)
      .set({
        brand: "Patagonia",
        photoKey: `items/${userId}/${shell}/${version}`,
        estTempLowC: 0,
        estTempHighC: 10,
      })
      .where(eq(wardrobeItems.id, shell));
    const vest = await makeItem({ userId, name: "Vest", layer: "outer" });
    await db
      .update(wardrobeItems)
      .set({ estTempLowC: 10, estTempHighC: 20 })
      .where(eq(wardrobeItems.id, vest));
    const kitId = await makeEntry({ userId, runId });

    const photos = `/v1/closet/pieces/${shell}/photos`;
    const none = z.null().parse(JSON.parse("null"));
    expect(await bodyOf(`/v1/runs/${runId}/kit-options`, bearer)).toStrictEqual(
      {
        data: {
          distanceM: 5000,
          conditions: READING,
          weatherPending: false,
          kitId,
          visibility: "shared",
          groups: [
            {
              group: "outer",
              matchCount: 1,
              hiddenCount: 1,
              pieces: [
                {
                  id: shell,
                  name: "Houdini",
                  brand: "Patagonia",
                  category: "top",
                  layer: "outer",
                  kind: "Jacket",
                  matches: true,
                  untested: false,
                  photo: {
                    thumb: `${photos}/thumb?v=${version}`,
                    card: `${photos}/card?v=${version}`,
                    full: `${photos}/full?v=${version}`,
                  },
                },
                {
                  id: vest,
                  name: "Vest",
                  brand: none,
                  category: "top",
                  layer: "outer",
                  kind: "Top",
                  matches: false,
                  untested: false,
                },
              ],
            },
          ],
        },
      },
    );
  });

  it("says the weather is on its way, or that there is none", async () => {
    const { userId, bearer } = await signedIn();
    for (const [weatherStatus, weatherPending] of [
      ["pending", true],
      ["failed", false],
    ] as const) {
      const runId = await makeRun({ userId, lat: 1, lng: 1, weatherStatus });
      expect(
        await bodyOf(`/v1/runs/${runId}/kit-options`, bearer),
      ).toStrictEqual({
        data: {
          distanceM: 5000,
          weatherPending,
          visibility: "private",
          groups: [],
        },
      });
    }
  });

  it("answers another runner's run as one that is not there", async () => {
    const { bearer } = await signedIn();
    const other = await signedIn();
    const theirs = await makeRun({ userId: other.userId });
    for (const runId of [theirs, newUlid()]) {
      const { status, body } = await call(
        `/v1/runs/${runId}/kit-options`,
        bearer,
      );
      expect(status).toBe(404);
      expect(body).toMatchObject({ code: "NOT_FOUND" });
    }
  });
});

describe("who sees a kit, on the picker", () => {
  it("is what a new kit would start at, and then what the run's kit is", async () => {
    const { userId, bearer } = await signedIn();
    const runId = await makeRun({ userId });
    const seen = async () => {
      const body = await bodyOf(`/v1/runs/${runId}/kit-options`, bearer);
      return kitSchemas().options.parse(body).data.visibility;
    };
    // An unconfirmed runner's starts private, whatever their default.
    await db
      .insert(userProfiles)
      .values({ userId, defaultAudience: "world" })
      .onConflictDoUpdate({
        target: userProfiles.userId,
        set: { defaultAudience: "world" },
      });
    expect(await seen()).toBe("private");
    await confirm(userId);
    expect(await seen()).toBe("public");
    await makeEntry({ userId, runId, audience: "runners" });
    expect(await seen()).toBe("shared");
  });
});

describe("GET /v1/runs/{runId}/suggested-kit", () => {
  it("is the runner's own kit nearest the run, dated where it was run", async () => {
    const { userId, bearer } = await signedIn();
    const before = await weatheredRun(userId, NOW - 86_400);
    const tee = await makeItem({ userId });
    const id = await makeEntry({ userId, runId: before, itemIds: [tee] });
    const runId = await weatheredRun(userId, NOW);
    expect(
      await bodyOf(`/v1/runs/${runId}/suggested-kit`, bearer),
    ).toStrictEqual({
      data: {
        kit: {
          id,
          pieceIds: [tee],
          startedAt: "2025-09-03T07:33:20-08:00",
          timeZone: "America/Anchorage",
          conditions: READING,
          feelsLikeDeltaC: 0,
        },
      },
    });
  });

  it("is none for a run with nothing near it, or another's", async () => {
    const { userId, bearer } = await signedIn();
    const other = await signedIn();
    for (const runId of [
      await weatheredRun(userId, NOW),
      await weatheredRun(other.userId, NOW + 3600),
    ]) {
      expect(
        await bodyOf(`/v1/runs/${runId}/suggested-kit`, bearer),
      ).toStrictEqual({ data: {} });
    }
  });

  it("keeps the sky of a band the runner set", async () => {
    const { userId, bearer } = await signedIn();
    const before = await makeRun({ userId, lat: 2, lng: 2 });
    await makeManualBand(before, 7, "damp");
    const tee = await makeItem({ userId });
    await makeEntry({ userId, runId: before, itemIds: [tee] });
    const runId = await makeRun({ userId, lat: 2, lng: 2 });
    await makeManualBand(runId, 7, "damp");
    expect(
      await bodyOf(`/v1/runs/${runId}/suggested-kit`, bearer),
    ).toMatchObject({
      data: { kit: { conditions: { source: "manual", sky: "damp" } } },
    });
  });
});

describe("POST /v1/kits", () => {
  it("puts the kit on the run once per key, and says where it is", async () => {
    const { userId, bearer } = await signedIn();
    const runId = await makeRun({ userId });
    const tee = await makeItem({ userId });
    const key = newUlid();
    const made = await attach(bearer, { runId, pieceIds: [tee] }, key);
    expect(made.status).toBe(201);
    const { id } = madeSchema.parse(made.body).data;
    expect(made.body).toStrictEqual({ data: { id } });
    expect(made.headers.get("location")).toBe(`/v1/kits/${id}`);
    const repeat = await attach(bearer, { runId, pieceIds: [tee] }, key);
    expect(repeat.status).toBe(201);
    expect(repeat.body).toStrictEqual(made.body);
    expect(await kitsOn(runId)).toStrictEqual([{ id }]);
    expect(await piecesOn(id)).toStrictEqual([{ id: tee }]);
  });

  it("answers the kit a run already has, its pieces as they were", async () => {
    const { userId, bearer } = await signedIn();
    const runId = await makeRun({ userId });
    const [tee, vest] = [
      await makeItem({ userId }),
      await makeItem({ userId }),
    ];
    const kitId = await makeEntry({ userId, runId, itemIds: [tee] });
    const again = await attach(bearer, { runId, pieceIds: [vest] });
    expect(again.status).toBe(201);
    expect(again.body).toStrictEqual({ data: { id: kitId } });
    expect(await piecesOn(kitId)).toStrictEqual([{ id: tee }]);
  });

  it("starts at the runner's default, or at who they chose to see it", async () => {
    const { userId, bearer } = await signedIn();
    await confirm(userId);
    for (const [visibility, audience] of [
      [undefined, "runners"],
      ["private", "private"],
      ["shared", "runners"],
      ["public", "world"],
    ] as const) {
      const runId = await makeRun({ userId });
      const made = await attach(bearer, {
        runId,
        pieceIds: [],
        ...(visibility !== undefined && { visibility }),
      });
      expect(made.status).toBe(201);
      expect(await audiencesOn(runId), visibility).toStrictEqual([audience]);
    }
  });

  it("keeps an unconfirmed runner's kit private, whatever they chose", async () => {
    const { userId, bearer } = await signedIn();
    for (const visibility of ["shared", "public"]) {
      const runId = await makeRun({ userId });
      const made = await attach(bearer, { runId, pieceIds: [], visibility });
      expect(made.status).toBe(201);
      expect(await audiencesOn(runId)).toStrictEqual(["private"]);
    }
  });

  it("never changes who sees a kit already there, by its own key or a newer one", async () => {
    const { userId, bearer } = await signedIn();
    await confirm(userId);
    const runId = await makeRun({ userId });
    const key = newUlid();
    const body = { runId, pieceIds: [] };
    const made = await attach(bearer, { ...body, visibility: "private" }, key);
    for (const again of [key, newUlid()]) {
      const wider = { ...body, visibility: "public" };
      const repeat = await attach(bearer, wider, again);
      expect(repeat.body).toStrictEqual(made.body);
      expect(await audiencesOn(runId)).toStrictEqual(["private"]);
    }
  });

  it("puts a kit attached as private in nobody else's feed, from the first moment", async () => {
    const { userId, bearer } = await signedIn();
    const other = await signedIn();
    await confirm(userId);
    await db.insert(follows).values({
      followerId: other.userId,
      followeeId: userId,
      createdAt: NOW,
    });
    const idsIn = async () => {
      const body = await bodyOf("/v1/feed", other.bearer);
      const kits = z.array(z.object({ id: z.string().max(26) })).max(50);
      return z
        .object({ data: kits })
        .parse(body)
        .data.map(({ id }) => id);
    };
    const attached = async (visibility: string) => {
      const runId = await makeRun({ userId });
      const made = await attach(bearer, { runId, pieceIds: [], visibility });
      return madeSchema.parse(made.body).data.id;
    };
    const hidden = await attached("private");
    expect(await idsIn()).toStrictEqual([]);
    const read = await call(`/v1/kits/${hidden}`, other.bearer);
    expect(read.status).toBe(404);
    const shared = await attached("shared");
    expect(await idsIn()).toStrictEqual([shared]);
  });

  it("makes nothing for a repeat that arrives after the kit was taken back", async () => {
    const { userId, bearer } = await signedIn();
    const runId = await makeRun({ userId });
    const key = newUlid();
    const made = await attach(bearer, { runId, pieceIds: [] }, key);
    const { id } = madeSchema.parse(made.body).data;
    await db.delete(outfitEntries).where(eq(outfitEntries.id, id));
    const late = await attach(bearer, { runId, pieceIds: [] }, key);
    expect(late.body).toStrictEqual(made.body);
    expect(await kitsOn(runId)).toStrictEqual([]);
  });

  it("answers another runner's run as one that is not there", async () => {
    const { bearer } = await signedIn();
    const other = await signedIn();
    const theirs = await makeRun({ userId: other.userId });
    for (const runId of [theirs, newUlid()]) {
      const refused = await attach(bearer, { runId, pieceIds: [] });
      expect(refused.status).toBe(404);
      expect(refused.body).toMatchObject({ code: "NOT_FOUND" });
    }
    expect(await kitsOn(theirs)).toStrictEqual([]);
  });

  it("refuses a piece that is retired, and one that is not the runner's, alike", async () => {
    const { userId, bearer } = await signedIn();
    const other = await signedIn();
    const runId = await makeRun({ userId });
    const retired = await makeItem({ userId });
    await db
      .update(wardrobeItems)
      .set({ retired: true })
      .where(eq(wardrobeItems.id, retired));
    const theirs = await makeItem({ userId: other.userId });
    const answers: unknown[] = [];
    for (const piece of [retired, theirs]) {
      const { status, body } = await attach(bearer, {
        runId,
        pieceIds: [piece],
      });
      expect(status).toBe(409);
      expect(body).toMatchObject({ code: "CONFLICT" });
      answers.push(body);
    }
    expect(answers[0]).toStrictEqual(answers[1]);
    expect(await kitsOn(runId)).toStrictEqual([]);
  });

  it("refuses more pieces than a kit holds, and a press with no key", async () => {
    const { userId, bearer } = await signedIn();
    const runId = await makeRun({ userId });
    const many = Array.from({ length: 41 }, () => newUlid());
    const crowded = await attach(bearer, { runId, pieceIds: many });
    expect(crowded.status).toBe(400);
    expect(crowded.body).toMatchObject({ issues: [{ path: ["pieceIds"] }] });
    const keyless = await call("/v1/kits", bearer, {
      body: { runId, pieceIds: [] },
    });
    expect(keyless.status).toBe(400);
    expect(await kitsOn(runId)).toStrictEqual([]);
  });

  it("still throws what is no refusal", async () => {
    const { userId } = await signedIn();
    const broken = {
      get runId(): string {
        throw new Error("broken");
      },
      pieceIds: [],
    };
    await expect(
      addKit({
        session: { userId, sessionId: newUlid() },
        body: broken,
        idempotencyKey: newUlid(),
      }),
    ).rejects.toThrow(new Error("broken"));
  });
});

describe("the kit's rows, from a table of their own", () => {
  it("attach a kit and answer it", async () => {
    const { userId } = await signedIn();
    const runId = await makeRun({ userId });
    const tee = await makeItem({ userId });
    const sent = JSON.stringify({ runId, pieceIds: [tee] });
    const made = await answeredBy("attachKit", userId, {
      readBody: () => Promise.resolve(new TextEncoder().encode(sent)),
      bodyType: "application/json",
      idempotencyKey: newUlid(),
    });
    const [kit] = await kitsOn(runId);
    expect(made).toMatchObject({
      answer: "created",
      location: `/v1/kits/${String(kit?.id)}`,
    });
    expect(
      await answeredBy("kit", userId, { params: { kitId: String(kit?.id) } }),
    ).toMatchObject({ answer: "body", body: { data: { id: kit?.id } } });
  });
});
