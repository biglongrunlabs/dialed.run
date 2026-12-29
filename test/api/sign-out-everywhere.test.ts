import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { session } from "../../src/db/schema-auth";
import { accountDeletions } from "../../src/db/schema-core";
import { primaryCoreDb } from "../../src/env";
import { API_ORIGIN } from "../../src/lib/api-origin";
import { newUlid } from "../../src/lib/ids";
import { issueEmailLink } from "../../src/modules/account/verification/email-links";
import { confirmEmail } from "../../src/modules/account/verification/verification";
import { apiDeps, serveApi } from "../../src/modules/api";
import { account, bearerFor, cookieFor, signedIn } from "../auth/app-sessions";
import { liveToken, readApi } from "./helpers";

/**
 * Sign out everywhere from the app (design 403), through the real frame:
 * what it ends, and what it leaves alone.
 */
const db = primaryCoreDb();

function send(method: string, path: string, bearer: string): Promise<Response> {
  return serveApi(
    new Request(`${API_ORIGIN}${path}`, {
      method,
      headers: { authorization: `Bearer ${bearer}` },
    }),
    apiDeps(),
  );
}

function signOutEverywhere(bearer: string): Promise<Response> {
  return send("POST", "/v1/auth/sign-out-everywhere", bearer);
}

function openChange(userId: string): Promise<string> {
  return issueEmailLink(db, {
    userId,
    purpose: "change",
    email: `moved-${newUlid().toLowerCase()}@example.com`,
  });
}

describe("POST /v1/auth/sign-out-everywhere", () => {
  let runner: Awaited<ReturnType<typeof account>>;
  let bearer: string;
  let bystander: Awaited<ReturnType<typeof signedIn>>;

  beforeEach(async () => {
    runner = await account();
    bearer = await bearerFor(runner.email);
    bystander = await signedIn();
  });

  it("ends the caller's session, their other phone's and the web's, and nobody else's", async () => {
    const otherPhone = await bearerFor(runner.email);
    await cookieFor(runner.email);
    const mine = eq(session.userId, runner.userId);
    expect(await db.$count(session, mine)).toBe(3);

    const answered = await signOutEverywhere(bearer);

    expect(answered.status).toBe(200);
    expect(await answered.json()).toStrictEqual({ signedOut: true });
    expect(await db.$count(session, mine)).toBe(0);
    for (const ended of [bearer, otherPhone]) {
      const next = await send("GET", "/v1/session", ended);
      expect(next.status).toBe(401);
    }
    const theirs = await send("GET", "/v1/session", bystander.bearer);
    expect(theirs.status).toBe(200);
  });

  it("refuses a repeat as signed out", async () => {
    await signOutEverywhere(bearer);
    const again = await signOutEverywhere(bearer);
    expect(again.status).toBe(401);
    expect(await again.json()).toMatchObject({ code: "AUTH_REQUIRED" });
  });

  it("ends nothing when the session that asked has ended since its gate read it", async () => {
    const link = await openChange(runner.userId);
    // A late copy of the request: its gate read a session that is gone by
    // the time it ends anything.
    const late = await serveApi(
      new Request(`${API_ORIGIN}/v1/auth/sign-out-everywhere`, {
        method: "POST",
      }),
      {
        ...apiDeps(),
        sessionGate: () =>
          Promise.resolve({
            held: true,
            session: { userId: runner.userId, sessionId: newUlid() },
          }),
      },
    );
    expect(late.status).toBe(401);
    expect(late.headers.get("www-authenticate")).toBe(
      'Bearer error="invalid_token"',
    );
    expect(await late.json()).toMatchObject({ code: "AUTH_REQUIRED" });
    const still = await send("GET", "/v1/session", bearer);
    expect(still.status).toBe(200);
    expect(await confirmEmail(db, link)).toMatchObject({ state: "confirmed" });
  });

  it("withdraws the runner's open change-email link, and nobody else's", async () => {
    const link = await openChange(runner.userId);
    const theirs = await openChange(bystander.userId);

    await signOutEverywhere(bearer);

    expect(await confirmEmail(db, link)).toStrictEqual({
      state: "expired",
      purpose: "change",
    });
    expect(await confirmEmail(db, theirs)).toMatchObject({
      state: "confirmed",
    });
  });

  it("lets a runner inside their deletion's week end their sessions", async () => {
    await db
      .insert(accountDeletions)
      .values({ userId: runner.userId, requestedAt: 1, purgeAfter: 2 });
    const answered = await signOutEverywhere(bearer);
    expect(answered.status).toBe(200);
  });

  it("leaves a read token working", async () => {
    const { token } = await liveToken({}, runner.userId);
    await signOutEverywhere(bearer);
    const read = await readApi("/v1/bands", token);
    expect(read.status).toBe(200);
  });
});
