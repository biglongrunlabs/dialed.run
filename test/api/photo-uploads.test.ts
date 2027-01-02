import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  entryPhotos,
  rateLimits,
  wardrobeItems,
} from "../../src/db/schema-core";
import { env, primaryCoreDb } from "../../src/env";
import { API_ORIGIN } from "../../src/lib/api-origin";
import { entryPhotoPrefix } from "../../src/lib/entry-photo-key";
import {
  garmentVersionKey,
  photoKeyFor,
} from "../../src/lib/garment-photo-key";
import { newUlid } from "../../src/lib/ids";
import { nowSeconds } from "../../src/lib/now";
import {
  allowedPhotoTypes,
  maxPhotoBytes,
  maxPhotosPerEntry,
  PHOTO_UPLOADS_PER_DAY,
  PHOTOS_HELD_AT_ONCE,
} from "../../src/lib/photo-constraints";
import { photoLongEdge } from "../../src/lib/photo-pipeline";
import { REPORTED_FAILURE } from "../../src/modules/api/answers";
import { apiDeps } from "../../src/modules/api/deps";
import { operationRows } from "../../src/modules/api/operation-rows";
import { refusedPhoto } from "../../src/modules/api/photo-refusals";
import { setPiecePhoto } from "../../src/modules/api/photos";
import { serveApi } from "../../src/modules/api/serve";
import { signedIn } from "../auth/app-sessions";
import { makeEntry, makeItem, makeRun } from "../feed/helpers";
import {
  hasMetadata,
  jpegWithGps,
  oversizedJpegHeader,
  tinyJpeg,
} from "../feed/photos-fixture";
import { heldGarmentPhotos } from "../held-photo-rows";
import { countRow } from "../rate-limit-rows";
import { withoutClassifierKey } from "../without-classifier-key";
import { documentOf } from "./openapi-document";

/**
 * A piece's photo and a kit's, added and taken off (design 393), through
 * the real frame: the form, the pipeline, each refusal's code, and what
 * R2 and D1 hold after.
 */
const db = primaryCoreDb();

// No classifier is called: a photo is stored `pending`, as with no key.
withoutClassifierKey();
afterEach(() => vi.restoreAllMocks());

interface Asked {
  readonly bearer?: string;
  readonly key?: string;
  readonly form?: FormData;
  readonly method?: string;
}

/**
 * What the API answers, through the Worker's own deps over a table built
 * for this request: the isolate's kept one is built by whichever test asks
 * first, so a later test would not be seen to run a row's handler.
 */
async function ask(
  path: string,
  { bearer, key, form, method = "POST" }: Asked,
) {
  const headers = new Headers();
  if (bearer !== undefined) headers.set("authorization", `Bearer ${bearer}`);
  if (key !== undefined) headers.set("idempotency-key", key);
  const response = await serveApi(
    new Request(`${API_ORIGIN}${path}`, {
      method,
      headers,
      ...(form !== undefined && { body: form }),
    }),
    { ...apiDeps(), operations: operationRows(), keepAlive: vi.fn() },
  );
  const body: unknown = await response.json();
  return { status: response.status, headers: response.headers, body };
}

function formOf(bytes: Uint8Array<ArrayBuffer>, type = "image/jpeg"): FormData {
  const form = new FormData();
  form.set("photo", new File([bytes], "run.jpg", { type }));
  return form;
}

async function jpegForm(): Promise<FormData> {
  return formOf(new Uint8Array(await tinyJpeg()));
}

const problemSchema = z.object({
  code: z.string().max(40),
  issues: z.unknown().optional(),
});

function codeOf(answer: { body: unknown }): string {
  return problemSchema.parse(answer.body).code;
}

async function keysUnder(prefix: string): Promise<string[]> {
  const { objects } = await env.MEDIA.list({ prefix });
  return objects.map(({ key }) => key);
}

async function photoKeyOf(pieceId: string) {
  const [row] = await db
    .select({ photoKey: wardrobeItems.photoKey })
    .from(wardrobeItems)
    .where(eq(wardrobeItems.id, pieceId));
  return row?.photoKey;
}

function photosOn(kitId: string) {
  return db
    .select({ id: entryPhotos.id })
    .from(entryPhotos)
    .where(eq(entryPhotos.entryId, kitId));
}

async function runnerWithPiece() {
  const runner = await signedIn();
  const pieceId = await makeItem({ userId: runner.userId, name: "Houdini" });
  return { ...runner, pieceId, path: `/v1/closet/pieces/${pieceId}/photo` };
}

async function runnerWithKit() {
  const runner = await signedIn();
  const { userId } = runner;
  const runId = await makeRun({ userId });
  const kitId = await makeEntry({ userId, runId });
  return { ...runner, kitId, path: `/v1/kits/${kitId}/photos` };
}

const madePieceSchema = z.object({
  data: z.object({ version: z.string().max(26) }),
});
/**
Bytes that are no photo, `length` of them.
*/
function blankForm(length: number): FormData {
  return formOf(new Uint8Array(length));
}

/**
A JPEG's header that claims this size, and no picture after it.
*/
function headerForm(width: number, height: number): FormData {
  return formOf(new Uint8Array(oversizedJpegHeader(width, height)));
}

const madeKitSchema = z.object({ data: z.object({ id: z.string().max(26) }) });

/**
An upload to `path` that is expected to land.
*/
async function uploaded(path: string, bearer: string): Promise<unknown> {
  const { status, body } = await ask(path, {
    bearer,
    key: newUlid(),
    form: await jpegForm(),
  });
  expect(status).toBe(201);
  return body;
}

describe("POST /v1/closet/pieces/{pieceId}/photo", () => {
  it("stores the photo as the web does, and says where each size is", async () => {
    const { userId, bearer, pieceId, path } = await runnerWithPiece();
    const sent = await jpegWithGps();

    const { status, headers, body } = await ask(path, {
      bearer,
      key: newUlid(),
      form: formOf(new Uint8Array(sent)),
    });

    expect(status).toBe(201);
    const { version } = madePieceSchema.parse(body).data;
    const photos = `/v1/closet/pieces/${pieceId}/photos`;
    expect(body).toStrictEqual({
      data: {
        version,
        photo: {
          thumb: `${photos}/thumb?v=${version}`,
          card: `${photos}/card?v=${version}`,
          full: `${photos}/full?v=${version}`,
        },
      },
    });
    expect(headers.get("location")).toBe(`${photos}/full?v=${version}`);
    const stored = garmentVersionKey(userId, pieceId, version);
    expect(await photoKeyOf(pieceId)).toBe(stored);
    // Re-encoded by the pipeline: what the phone wrote is not in it.
    const original = await env.MEDIA.get(`${stored}/original.jpg`);
    const bytes = new Uint8Array(
      (await original?.arrayBuffer()) ?? new ArrayBuffer(0),
    );
    expect(bytes.byteLength).toBeGreaterThan(0);
    expect(hasMetadata(sent)).toBe(true);
    expect(hasMetadata(bytes)).toBe(false);
  });

  it("answers a repeat of its key with the first photo, storing nothing", async () => {
    const { userId, bearer, pieceId, path } = await runnerWithPiece();
    const key = newUlid();
    const first = await ask(path, { bearer, key, form: await jpegForm() });
    const stored = await keysUnder(photoKeyFor(userId, pieceId));

    const again = await ask(path, { bearer, key, form: await jpegForm() });

    expect(again.status).toBe(201);
    expect(again.body).toStrictEqual(first.body);
    expect(stored).toHaveLength(4);
    expect(await keysUnder(photoKeyFor(userId, pieceId))).toStrictEqual(stored);
  });

  it("refuses a key that stored another piece's photo", async () => {
    const { userId, bearer, path } = await runnerWithPiece();
    const key = newUlid();
    await ask(path, { bearer, key, form: await jpegForm() });
    const other = await makeItem({ userId, name: "Vest" });

    const answer = await ask(`/v1/closet/pieces/${other}/photo`, {
      bearer,
      key,
      form: await jpegForm(),
    });

    expect(answer.status).toBe(409);
    expect(codeOf(answer)).toBe("CONFLICT");
    expect(await photoKeyOf(other)).toBeNull();
  });

  it("is not found on another runner's piece", async () => {
    const { pieceId, path } = await runnerWithPiece();
    const { bearer } = await signedIn();

    const answer = await ask(path, {
      bearer,
      key: newUlid(),
      form: await jpegForm(),
    });

    expect(answer.status).toBe(404);
    expect(await photoKeyOf(pieceId)).toBeNull();
  });

  it("tells each refusal apart, storing nothing", async () => {
    const { bearer, pieceId, path } = await runnerWithPiece();
    const jpeg = new Uint8Array(await tinyJpeg());
    const cases: readonly (readonly [FormData, number, string])[] = [
      [formOf(jpeg, "image/gif"), 415, "PHOTO_TYPE_UNSUPPORTED"],
      [blankForm(maxPhotoBytes() + 1), 413, "PAYLOAD_TOO_LARGE"],
      [headerForm(6000, 4000), 413, "PAYLOAD_TOO_LARGE"],
      [blankForm(0), 422, "PHOTO_UNREADABLE"],
      [formOf(new Uint8Array([1, 2, 3])), 422, "PHOTO_UNREADABLE"],
      // A header the budget takes, and no picture after it.
      [headerForm(64, 48), 422, "PHOTO_UNREADABLE"],
    ];
    for (const [form, status, code] of cases) {
      const answer = await ask(path, { bearer, key: newUlid(), form });
      expect([answer.status, codeOf(answer)]).toStrictEqual([status, code]);
    }
    expect(await photoKeyOf(pieceId)).toBeNull();
  });

  it("says when the day's uploads are used up, and when to come back", async () => {
    const { userId, bearer, path } = await runnerWithPiece();
    await db
      .insert(rateLimits)
      .values(
        countRow("photo-runner", userId, PHOTO_UPLOADS_PER_DAY, nowSeconds()),
      );

    const answer = await ask(path, {
      bearer,
      key: newUlid(),
      form: await jpegForm(),
    });

    expect(answer.status).toBe(429);
    const wait = Number(answer.headers.get("retry-after"));
    // The day's window, not the minute a limiter that says nothing waits.
    expect(wait).toBeGreaterThan(60);
    expect(wait).toBeLessThanOrEqual(24 * 60 * 60);
  });

  it("says the runner's last photos are still being checked", async () => {
    const { userId, bearer, path } = await runnerWithPiece();
    await heldGarmentPhotos(userId, PHOTOS_HELD_AT_ONCE);

    const answer = await ask(path, {
      bearer,
      key: newUlid(),
      form: await jpegForm(),
    });

    expect(answer.status).toBe(409);
    expect(codeOf(answer)).toBe("PHOTOS_BEING_CHECKED");
  });

  it("is a 500 when storage fails, never the storage's words", async () => {
    const { userId, bearer, pieceId, path } = await runnerWithPiece();
    const failure = new Error("bucket is down");
    vi.spyOn(env.MEDIA, "put").mockRejectedValue(failure);
    const reported = vi.spyOn(console, "error").mockImplementation(() => {
      // Sentry is disabled in tests and logs instead; read it here.
    });

    const answer = await ask(path, {
      bearer,
      key: newUlid(),
      form: await jpegForm(),
    });

    expect(answer.status).toBe(500);
    expect(JSON.stringify(answer.body)).not.toContain("bucket");
    expect(reported.mock.calls).toStrictEqual([
      [
        "[sentry-disabled]",
        { surface: "closet-photo-upload", userId, itemId: pieceId },
        failure,
      ],
    ]);
  });

  it("answers a reported failure for a failure the pipeline did not name", async () => {
    const { userId, pieceId } = await runnerWithPiece();
    vi.spyOn(env.MEDIA, "put").mockRejectedValue(new Error("bucket is down"));
    vi.spyOn(console, "error").mockImplementation(() => {
      // Sentry is disabled in tests and logs instead.
    });
    const photo = new File([new Uint8Array(await tinyJpeg())], "run.jpg", {
      type: "image/jpeg",
    });

    await expect(
      setPiecePhoto({
        session: { userId, sessionId: newUlid() },
        params: { pieceId },
        body: { photo },
        idempotencyKey: newUlid(),
      }),
    ).resolves.toBe(REPORTED_FAILURE);
  });
});

describe("the form an upload takes", () => {
  it("refuses anything but one photo, as a file", async () => {
    const { bearer, pieceId, path } = await runnerWithPiece();
    const text = new FormData();
    text.set("photo", "a photo");
    const twice = await jpegForm();
    twice.append("photo", new File([new Uint8Array(1)], "b.jpg"));
    const more = await jpegForm();
    more.set("itemId", pieceId);
    for (const form of [new FormData(), text, twice, more]) {
      const answer = await ask(path, { bearer, key: newUlid(), form });
      expect([answer.status, codeOf(answer)]).toStrictEqual([
        400,
        "INVALID_REQUEST",
      ]);
    }
    expect(await photoKeyOf(pieceId)).toBeNull();
  });

  it("refuses a body that is not the form its type says", async () => {
    const { bearer, path } = await runnerWithPiece();
    for (const type of [
      "multipart/form-data; boundary=x",
      "application/json",
    ]) {
      const response = await serveApi(
        new Request(`${API_ORIGIN}${path}`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${bearer}`,
            "idempotency-key": newUlid(),
            "content-type": type,
          },
          body: "{}",
        }),
        { ...apiDeps(), keepAlive: vi.fn() },
      );
      const { issues } = problemSchema.parse(await response.json());
      expect(response.status, type).toBe(400);
      expect(issues, type).toStrictEqual([{ path: [], code: "invalid_type" }]);
    }
  });

  it("asks for the key before it reads the body", async () => {
    const { bearer, path } = await runnerWithPiece();
    const answer = await ask(path, { bearer, form: await jpegForm() });

    expect(answer.status).toBe(400);
    expect(problemSchema.parse(answer.body).issues).toStrictEqual([
      { path: ["Idempotency-Key"], code: "invalid_type" },
    ]);
  });

  it("refuses a request with no session before it reads the body", async () => {
    const { path } = await runnerWithPiece();
    const request = new Request(`${API_ORIGIN}${path}`, {
      method: "POST",
      headers: { "idempotency-key": newUlid() },
      body: await jpegForm(),
    });

    const response = await serveApi(request, {
      ...apiDeps(),
      keepAlive: vi.fn(),
    });

    expect(response.status).toBe(401);
    expect(request.bodyUsed).toBe(false);
  });

  it("refuses a body past the photo's ceiling, and a JSON row still stops at a megabyte", async () => {
    const { bearer, path } = await runnerWithPiece();
    const over = await ask(path, {
      bearer,
      key: newUlid(),
      form: blankForm(maxPhotoBytes() + 1024 * 1024),
    });
    expect([over.status, codeOf(over)]).toStrictEqual([
      413,
      "PAYLOAD_TOO_LARGE",
    ]);

    const megabyte = "x".repeat(1024 * 1024);
    const json = await serveApi(
      new Request(`${API_ORIGIN}/v1/kits`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${bearer}`,
          "idempotency-key": newUlid(),
          "content-type": "application/json",
        },
        body: JSON.stringify(megabyte),
      }),
      { ...apiDeps(), keepAlive: vi.fn() },
    );
    expect(json.status).toBe(413);
  });
});

async function pieceWithPhoto() {
  const runner = await runnerWithPiece();
  const made = await uploaded(runner.path, runner.bearer);
  return { ...runner, version: madePieceSchema.parse(made).data.version };
}

describe("DELETE /v1/closet/pieces/{pieceId}/photo", () => {
  it("takes the photo off, and a repeat finds it done", async () => {
    const { userId, bearer, pieceId, path, version } = await pieceWithPhoto();
    const removal = { bearer, method: "DELETE" };

    const first = await ask(`${path}?v=${version}`, removal);
    const again = await ask(`${path}?v=${version}`, removal);

    for (const { status, body } of [first, again]) {
      expect(status).toBe(200);
      expect(body).toStrictEqual({ data: { id: pieceId } });
    }
    expect(await photoKeyOf(pieceId)).toBeNull();
    expect(await keysUnder(photoKeyFor(userId, pieceId))).toStrictEqual([]);
  });

  it("never takes off a photo that replaced the one the app showed", async () => {
    const { userId, bearer, pieceId, path, version } = await pieceWithPhoto();
    const made = madePieceSchema.parse(await uploaded(path, bearer));

    const late = await ask(`${path}?v=${version}`, {
      bearer,
      method: "DELETE",
    });

    expect([late.status, codeOf(late)]).toStrictEqual([409, "CONFLICT"]);
    expect(await photoKeyOf(pieceId)).toBe(
      garmentVersionKey(userId, pieceId, made.data.version),
    );
  });

  it("is not found on another runner's piece, and needs the version", async () => {
    const { bearer, pieceId, path, version } = await pieceWithPhoto();
    const other = await signedIn();

    const theirs = await ask(`${path}?v=${version}`, {
      bearer: other.bearer,
      method: "DELETE",
    });
    const unnamed = await ask(path, { bearer, method: "DELETE" });

    expect(theirs.status).toBe(404);
    expect(unnamed.status).toBe(400);
    expect(await photoKeyOf(pieceId)).not.toBeNull();
  });
});

describe("POST /v1/kits/{kitId}/photos", () => {
  it("adds a photo to the kit, and answers a repeat with the same one", async () => {
    const { userId, bearer, kitId, path } = await runnerWithKit();
    const key = newUlid();

    const first = await ask(path, { bearer, key, form: await jpegForm() });
    const again = await ask(path, { bearer, key, form: await jpegForm() });

    const { id } = madeKitSchema.parse(first.body).data;
    for (const { status, headers, body } of [first, again]) {
      expect(status).toBe(201);
      expect(body).toStrictEqual({ data: { id } });
      expect(headers.get("location")).toBe(`${path}/${id}`);
    }
    expect(await photosOn(kitId)).toStrictEqual([{ id }]);
    expect(await keysUnder(entryPhotoPrefix(userId, kitId))).toHaveLength(1);
  });

  it("refuses a photo past the kit's four", async () => {
    const { bearer, kitId, path } = await runnerWithKit();
    for (let index = 0; index < maxPhotosPerEntry; index += 1) {
      await uploaded(path, bearer);
    }

    const answer = await ask(path, {
      bearer,
      key: newUlid(),
      form: await jpegForm(),
    });

    expect([answer.status, codeOf(answer)]).toStrictEqual([
      409,
      "KIT_PHOTOS_FULL",
    ]);
    expect(await photosOn(kitId)).toHaveLength(maxPhotosPerEntry);
  });

  it("refuses a key that stored another kit's photo", async () => {
    const { userId, bearer, path } = await runnerWithKit();
    const key = newUlid();
    await ask(path, { bearer, key, form: await jpegForm() });
    const runId = await makeRun({ userId });
    const other = await makeEntry({ userId, runId });

    const answer = await ask(`/v1/kits/${other}/photos`, {
      bearer,
      key,
      form: await jpegForm(),
    });

    expect([answer.status, codeOf(answer)]).toStrictEqual([409, "CONFLICT"]);
    expect(await photosOn(other)).toStrictEqual([]);
  });

  it("is not found on another runner's kit, or on none", async () => {
    const { kitId, path } = await runnerWithKit();
    const { bearer } = await signedIn();
    for (const at of [path, `/v1/kits/${newUlid()}/photos`]) {
      const answer = await ask(at, {
        bearer,
        key: newUlid(),
        form: await jpegForm(),
      });
      expect(answer.status, at).toBe(404);
    }
    expect(await photosOn(kitId)).toStrictEqual([]);
  });

  it("says the day's limit, the photos still being checked, and a file it cannot take", async () => {
    const { userId, bearer, path } = await runnerWithKit();
    const send = (form: FormData) =>
      ask(path, { bearer, key: newUlid(), form });
    const jpeg = new Uint8Array(await tinyJpeg());
    const refusals: readonly (readonly [FormData, string])[] = [
      [formOf(jpeg, "image/gif"), "PHOTO_TYPE_UNSUPPORTED"],
      [blankForm(maxPhotoBytes() + 1), "PAYLOAD_TOO_LARGE"],
      [headerForm(64, 48), "PHOTO_UNREADABLE"],
    ];
    for (const [form, code] of refusals) {
      const answer = await send(form);
      expect(codeOf(answer)).toBe(code);
    }

    await db.delete(rateLimits).where(eq(rateLimits.subject, userId));
    await db
      .insert(rateLimits)
      .values(
        countRow("photo-runner", userId, PHOTO_UPLOADS_PER_DAY, nowSeconds()),
      );
    const limited = await send(formOf(jpeg));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(60);

    await heldGarmentPhotos(userId, PHOTOS_HELD_AT_ONCE);
    const waiting = await send(formOf(jpeg));
    expect(codeOf(waiting)).toBe("PHOTOS_BEING_CHECKED");
  });
});

describe("DELETE /v1/kits/{kitId}/photos/{photoId}", () => {
  it("takes one photo off and leaves the others", async () => {
    const { userId, bearer, kitId, path } = await runnerWithKit();
    const gone = madeKitSchema.parse(await uploaded(path, bearer)).data.id;
    const kept = madeKitSchema.parse(await uploaded(path, bearer)).data.id;
    const removal = { bearer, method: "DELETE" };

    const first = await ask(`${path}/${gone}`, removal);
    const again = await ask(`${path}/${gone}`, removal);

    expect(first.status).toBe(200);
    expect(first.body).toStrictEqual({ data: { id: gone } });
    expect(again.status).toBe(404);
    expect(await photosOn(kitId)).toStrictEqual([{ id: kept }]);
    expect(await keysUnder(entryPhotoPrefix(userId, kitId))).toHaveLength(1);
  });

  it("is not found under another kit's path, or for another runner", async () => {
    const { userId, bearer, kitId, path } = await runnerWithKit();
    const { id } = madeKitSchema.parse(await uploaded(path, bearer)).data;
    const runId = await makeRun({ userId });
    const otherKit = await makeEntry({ userId, runId });
    const other = await signedIn();

    const misnamed = await ask(`/v1/kits/${otherKit}/photos/${id}`, {
      bearer,
      method: "DELETE",
    });
    const theirs = await ask(`${path}/${id}`, {
      bearer: other.bearer,
      method: "DELETE",
    });

    expect(misnamed.status).toBe(404);
    expect(theirs.status).toBe(404);
    expect(await photosOn(kitId)).toStrictEqual([{ id }]);
  });
});

describe("a refusal's wait", () => {
  it("is what is left of the day, and never less than a second", () => {
    const wait = (until: number) =>
      refusedPhoto({ reason: "day-limit", until }, 100).retryAfterS;
    expect(wait(160)).toBe(60);
    expect(wait(100)).toBe(1);
    expect(refusedPhoto({ reason: "held" }, 100).retryAfterS).toBeUndefined();
  });
});

const photoPartSchema = z.object({
  properties: z.object({ photo: z.unknown() }),
});
const uploadFormSchema = z.object({
  schema: photoPartSchema,
  encoding: z.unknown(),
});
const uploadBodySchema = z.object({
  content: z.object({ "multipart/form-data": uploadFormSchema }),
});

describe("the limits the contract tells the app", () => {
  it("are the web's own", () => {
    const { paths } = documentOf(operationRows());
    const partOf = (path: string) =>
      uploadBodySchema.parse(paths[path]?.post?.requestBody).content[
        "multipart/form-data"
      ];
    const piece = partOf("/v1/closet/pieces/{pieceId}/photo");
    const kit = partOf("/v1/kits/{kitId}/photos");
    const photo = {
      type: "string",
      format: "binary",
      contentEncoding: "binary",
      maxLength: maxPhotoBytes(),
      "x-long-edge": photoLongEdge,
    };

    expect(piece.schema.properties.photo).toStrictEqual(photo);
    expect(kit.schema.properties.photo).toStrictEqual({
      ...photo,
      "x-max-per-kit": maxPhotosPerEntry,
    });
    for (const { encoding } of [piece, kit]) {
      expect(encoding).toStrictEqual({
        photo: { contentType: allowedPhotoTypes.join(", ") },
      });
    }
  });
});
