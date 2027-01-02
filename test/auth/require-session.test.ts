import { isRedirect } from "@tanstack/react-router";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  requireSignedIn,
  viewerContext,
} from "../../src/modules/auth/require-session";
import { sessionFromRequest } from "../../src/modules/auth/session";

/**
 * The loader-side gate. It was in `functions.ts` — unimportable, so
 * untestable — where a mutant could invert the check, empty the
 * destination, or drop the throw. The last of those is the quiet one:
 * `redirect()` *returns* the redirect, so the loader would carry on with a
 * null session and render the page it was guarding.
 */

const SIGNED_IN = { user: { id: "01JABCDEF" } };

/**
 * What better-auth actually hands back for a visitor with no cookie —
 * taken from the real call rather than written as a literal.
 */
function signedOut(): Promise<{ user: { id: string } } | null> {
  return sessionFromRequest(new Request("https://dialed.run/closet"));
}

const CLOSET = { pathname: "/closet", searchStr: "" };

/**
The redirect `requireSignedIn` throws for a signed-out visitor.
*/
function redirectFrom(
  session: { user: { id: string } } | null,
  location = CLOSET,
): unknown {
  try {
    requireSignedIn(session, location);
  } catch (error) {
    return error;
  }
  throw new Error("expected a redirect");
}

describe("requireSignedIn", () => {
  it("hands back a session that exists, narrowed to non-null", () => {
    expect(requireSignedIn(SIGNED_IN, CLOSET)).toBe(SIGNED_IN);
  });

  it("throws a redirect — it does not return one", async () => {
    const thrown = redirectFrom(await signedOut());
    expect(isRedirect(thrown)).toBe(true);
  });

  it("sends a signed-out visitor to the sign-in page", async () => {
    const thrown = redirectFrom(await signedOut());
    // TanStack wraps the target in `options` on the Response it throws.
    expect(thrown).toMatchObject({ options: { to: "/auth/login" } });
  });

  it("carries the guarded page as log-in's way back", async () => {
    const thrown = redirectFrom(await signedOut(), {
      pathname: "/call",
      searchStr: "?from=tab",
    });
    expect(thrown).toMatchObject({
      options: { to: "/auth/login", search: { redirect: "/call?from=tab" } },
    });
  });

  it("carries no way back from a page log-in may not return to", async () => {
    const thrown = redirectFrom(await signedOut(), {
      pathname: "/auth/signup",
      searchStr: "",
    });
    expect(thrown).toMatchObject({
      options: { to: "/auth/login", search: { redirect: undefined } },
    });
  });

  it("takes a session with a user, and nothing without one", () => {
    // A type with no bound would take anything a route hands it, so a call
    // that forgot to read the session would pass for a signed-in one.
    type Taken = Parameters<typeof requireSignedIn>[0];
    expectTypeOf<{ user: { id: string } } | null>().toExtend<Taken>();
    expectTypeOf<{ user: { id: string; name: string } }>().toExtend<Taken>();
    expectTypeOf<{ session: { id: string } }>().not.toExtend<Taken>();
    expectTypeOf<{ user: { name: string } }>().not.toExtend<Taken>();
    expectTypeOf<
      Promise<{ user: { id: string } } | null>
    >().not.toExtend<Taken>();
  });
});

/**
An emailed link to an entry, opened signed out.
*/
const ENTRY_LINK = { pathname: "/feed/entry/01ENTRY", searchStr: "?from=mail" };

describe("viewerContext", () => {
  it("is the signed-in viewer's id, as route context", async () => {
    await expect(
      viewerContext(
        () => Promise.resolve({ user: { id: "01USER" } }),
        ENTRY_LINK,
      ),
    ).resolves.toStrictEqual({ viewerId: "01USER" });
  });

  it("sends a signed-out visitor to log in, carrying the page as the way back", async () => {
    const answer = viewerContext(signedOut, ENTRY_LINK);
    await expect(answer).rejects.toSatisfy(isRedirect);
    await expect(answer).rejects.toMatchObject({
      options: {
        to: "/auth/login",
        search: { redirect: "/feed/entry/01ENTRY?from=mail" },
      },
    });
  });
});
