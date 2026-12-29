/**
 * What the log-in and log-out specs share: held answers, a watch on every
 * frame, and two runners with a piece each (#2452).
 */
import type { Page } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { session } from "../../src/db/schema-auth";
import { wardrobeItems } from "../../src/db/schema-core";
import { newUlid } from "../../src/lib/ids";
import { nowSeconds } from "../../src/lib/now";
import { userIdOf } from "../conformance/logging-fixtures";
import { expect } from "../support/a11y";
import { accountEmail } from "../support/accounts";
import type { DemoAccount } from "../support/accounts";
import { hydrated } from "../support/demo";
import { withLocalDb } from "../support/local-db";

/**
Not a secret: every demo account's, from `support/runner.ts`.
*/
const PASSPHRASE = ["a", "long", "enough", "password"].join("-");

/**
How long each server answer is held, so a page drawn before it is seen.
*/
const HELD_MS = 300;

/**
 * The two runners: a demo account each, whose handle starts with its name
 * (`support/accounts.setup.ts`), and a piece of their own (`seedPieces`).
 */
export const FIRST = {
  account: "closet",
  handle: "@closet_",
  piece: "First runner's shell",
} as const;
export const SECOND = {
  account: "feed",
  handle: "@feed_",
  piece: "Second runner's shell",
} as const;

/**
What is looked for on every frame. `Have a code?` is on home's logged-out face
alone.
*/
const MARKS = {
  "logged-out home": "Have a code?",
  "first runner": FIRST.handle,
  "first runner's piece": FIRST.piece,
  "second runner": SECOND.handle,
  "second runner's piece": SECOND.piece,
};

/**
 * Holds every answer a page asks the server for from here on, and notes each
 * path it is at with the marks on it, once, across page loads. The answer
 * waits, not the request, as on a slow network.
 */
export async function watchSlowly(page: Page): Promise<Set<string>> {
  const seen = new Set<string>();
  await page.exposeFunction("noteFrame", (frame: string) => {
    seen.add(frame);
  });
  await page.addInitScript((marks) => {
    const { document, location, requestAnimationFrame } = globalThis;
    let last = "";
    const look = () => {
      const text = document.querySelector("body")?.textContent ?? "";
      const found = Object.entries(marks)
        .filter(([, words]) => text.includes(words))
        .map(([mark]) => `, ${mark}`);
      const frame = `${location.pathname}${found.join("")}`;
      const note: unknown = Reflect.get(globalThis, "noteFrame");
      if (frame !== last && typeof note === "function") {
        last = frame;
        Reflect.apply(note, undefined, [frame]);
      }
      requestAnimationFrame(look);
    };
    look();
  }, MARKS);
  await page.route("**/_serverFn/**", async (route) => {
    // A kept connection the server has just closed is asked again.
    const response = await route.fetch({ maxRetries: 2 });
    await new Promise((resolve) => {
      setTimeout(resolve, HELD_MS);
    });
    await route.fulfill({ response });
  });
  return seen;
}

export async function openHydrated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await hydrated(page);
}

export async function logIn(page: Page, account: DemoAccount): Promise<void> {
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  await hydrated(page);
  await page.getByLabel("Email").fill(accountEmail(account));
  await page.getByLabel("Password").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Log in" }).click();
}

export async function onTheFeed(page: Page): Promise<void> {
  await expect(
    page.getByRole("heading", { level: 1, name: "Feed" }),
  ).toBeVisible();
  await hydrated(page);
}

/**
The closet, loaded and live, with `piece` in it.
*/
export async function onTheCloset(page: Page, piece: string): Promise<void> {
  await page.waitForURL(/\/closet$/u);
  await hydrated(page);
  await expect(page.getByText(piece)).toBeVisible();
}

const PIECES = [
  { id: newUlid(), ...FIRST },
  { id: newUlid(), ...SECOND },
];

/**
A piece in each runner's closet.
*/
export async function seedPieces(): Promise<void> {
  const rows = await Promise.all(
    PIECES.map(async ({ id, account, piece }) => ({
      id,
      userId: await userIdOf(account),
      name: piece,
      category: "top" as const,
      createdAt: nowSeconds(),
    })),
  );
  await withLocalDb(({ core }) => core.insert(wardrobeItems).values(rows));
}

/**
Takes them out again.
*/
export async function removePieces(): Promise<void> {
  const ids = PIECES.map(({ id }) => id);
  await withLocalDb(({ core }) =>
    core.delete(wardrobeItems).where(inArray(wardrobeItems.id, ids)),
  );
}

/**
The logged-in pages the first runner opens, by their links: the closet, then
Settings, so both are kept.
*/
export async function openClosetThenSettings(page: Page): Promise<void> {
  await openHydrated(page, "/auth/login?redirect=%2Fcloset");
  await logIn(page, FIRST.account);
  await onTheCloset(page, FIRST.piece);
  await page.getByRole("link", { name: "You", exact: true }).click();
  await page.getByRole("link", { name: "Settings" }).first().click();
  await expect(logOutButton(page)).toBeVisible();
}

export function logOutButton(page: Page) {
  return page.getByRole("button", { name: "Log out on this device" });
}

/**
 * Ends this browser's session on the server and leaves its cookie, as when
 * it is ended from another device. That session alone: the demo accounts'
 * saved ones are other specs'.
 */
export async function endSession(page: Page): Promise<void> {
  const cookies = await page.context().cookies();
  const [token] =
    cookies
      .find(({ name }) => name.endsWith("session_token"))
      ?.value.split(".", 1) ?? [];
  if (token === undefined) throw new Error("no session cookie to end");
  const ended = await withLocalDb(({ core }) =>
    core
      .delete(session)
      .where(eq(session.token, decodeURIComponent(token)))
      .returning({ id: session.id }),
  );
  expect(ended).toHaveLength(1);
}

/**
 * Logs out from Settings and goes Back, twice: to a page the first runner
 * had open, and to one before it. Each asks for a log-in and draws nothing of
 * theirs.
 */
export async function backAfterLogOut(page: Page): Promise<void> {
  const seen = await watchSlowly(page);
  await openClosetThenSettings(page);
  await logOutButton(page).click();
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
  await hydrated(page);
  seen.clear();
  await page.goBack();
  await expect(page).toHaveURL(/\/auth\/login\?redirect=%2Ffeed%2Fme/u);
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  await page.goto("/closet");
  await expect(page).toHaveURL(/\/auth\/login\?redirect=%2Fcloset/u);
  await hydrated(page);
  expect(framesOf(seen, "first runner")).toEqual([]);
}

/**
The frames that showed anything of a runner's.
*/
export function framesOf(
  seen: ReadonlySet<string>,
  who: "first runner" | "second runner",
): string[] {
  return [...seen].filter((frame) => frame.includes(who));
}
