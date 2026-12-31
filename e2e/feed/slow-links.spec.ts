/**
 * Covers, beside `feed.journey.spec.ts`: a pressed link whose page is slow
 * breathes in brackets, and nothing in its row moves (round 22 X3, round
 * 47 #122; #2477). One link of each kind that draws `ui/SlowLabel`: a
 * Settings row, a post in Following (another runner's, and the viewer's
 * own, whose time has "· You" after it), a run on a profile, and a tab
 * in either bar.
 *
 * Only a real browser lays the words out, so only here can they be seen
 * to stay still.
 */
import type { Locator, Page } from "@playwright/test";

import { nowSeconds } from "../../src/lib/now";
import {
  feedUserId,
  holdForever,
  moveToZone,
  removeSeeded,
  seedEntry,
  seeded,
  unfollowEveryone,
} from "../conformance/feed-support";
import { storageStateFor } from "../support/accounts";
import { expect, test } from "../support/a11y";
import { DESK, PHONE, bar } from "../support/bars";
import { hydrated } from "../support/demo";
import { noonZoneAt } from "../support/noon-zone";
import { RUNNER_PLACE, seedFollowedPost } from "./followed-runner";

test.use({ storageState: storageStateFor("feed") });

/**
The smallest screen the app reflows to (WCAG 1.4.10), then a phone and a desk.
*/
const WIDTHS = [{ width: 320, height: 568 }, PHONE, DESK];

interface Box {
  readonly text: string;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

interface Drawn {
  readonly words: readonly Box[];
  readonly brackets: readonly Box[];
}

/**
 * Every run of text a row draws, line by line, and where: its words, and
 * apart from them the breathing brackets. From the row's own corner, so a
 * page that scrolls to the pressed link does not count as a move.
 */
async function drawnIn(row: Locator): Promise<Drawn> {
  return row.evaluate((element) => {
    const corner = element.getBoundingClientRect();
    const words: Box[] = [];
    const brackets: Box[] = [];
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const node = texts.currentNode;
      const parent = node.parentElement;
      const isDrawn =
        parent?.closest(".sr-only") === null &&
        parent.checkVisibility({ visibilityProperty: true });
      if (!isDrawn) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const into = parent.closest(".breathe") === null ? words : brackets;
      for (const box of range.getClientRects()) {
        into.push({
          text: node.textContent ?? "",
          left: Math.round((box.left - corner.left) * 10) / 10,
          right: Math.round((box.right - corner.left) * 10) / 10,
          top: Math.round((box.top - corner.top) * 10) / 10,
        });
      }
    }
    return { words, brackets };
  });
}

/**
A late font changes every word's width.
*/
async function fontsReady(page: Page): Promise<void> {
  await page.locator("html").evaluate(async (html) => {
    await html.ownerDocument.fonts.ready;
  });
}

/**
 * The brackets stand either side of one word, on its line: the opening one
 * ends just before it starts, the closing one starts just after it ends.
 */
function expectFramed(drawn: Drawn, at: string): void {
  expect(drawn.brackets.map(({ text }) => text)).toStrictEqual(["[", "]"]);
  const [opening, closing] = drawn.brackets;
  if (opening === undefined || closing === undefined)
    throw new Error("no brackets");
  const GAP = 6;
  const framed = drawn.words.filter(
    (word) =>
      word.top === opening.top &&
      word.top === closing.top &&
      word.left >= opening.right &&
      word.left <= opening.right + GAP &&
      word.right <= closing.left &&
      word.right >= closing.left - GAP,
  );
  expect(framed, `the brackets are not around a word ${at}`).toHaveLength(1);
}

interface SlowLink {
  readonly url: string;
  /**
  What must stay as it was: the row, with the link in it.
  */
  readonly row: (page: Page) => Locator;
  /**
  Where to press.
  */
  readonly press: (row: Locator) => Locator;
}

interface AtWidth {
  readonly at: string;
  readonly drawn: Drawn;
}

/**
 * What is drawn at each width. The page is made narrower and wider and never
 * loaded again: a load is most of what these tests cost.
 */
async function drawnAtEach(page: Page, row: Locator): Promise<AtWidth[]> {
  const each: AtWidth[] = [];
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    each.push({
      at: `at ${String(size.width)}`,
      drawn: await drawnIn(row),
    });
  }
  return each;
}

/**
Neither bracket is past the screen's edge, nor makes the page scroll sideways.
*/
async function expectOnScreen(page: Page, row: Locator): Promise<void> {
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    const at = `at ${String(size.width)}`;
    const brackets = await row.locator(".breathe:visible").all();
    for (const bracket of brackets) {
      const box = await bracket.boundingBox();
      if (box === null) throw new Error("a bracket is not drawn");
      expect(box.x, `cut off ${at}`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `cut off ${at}`).toBeLessThanOrEqual(
        size.width,
      );
    }
    const overflow = await page
      .locator("html")
      .evaluate((html) => html.scrollWidth - html.clientWidth);
    expect(overflow, `scrolls sideways ${at}`).toBe(0);
  }
}

/**
 * Presses the link while every server call is held, and compares its row
 * before and while it waits, at each width.
 */
async function expectStill(page: Page, link: SlowLink): Promise<void> {
  await page.goto(link.url);
  await hydrated(page);
  await fontsReady(page);
  const row = link.row(page);
  const resting = await drawnAtEach(page, row);
  for (const { drawn } of resting) {
    expect(drawn.words).not.toHaveLength(0);
    expect(drawn.brackets).toHaveLength(0);
  }

  await page.route("**/_serverFn/**", holdForever);
  await link.press(row).click();
  await expect(row.locator(".breathe:visible")).toHaveCount(2);

  const waiting = await drawnAtEach(page, row);
  for (const [index, { at, drawn }] of waiting.entries()) {
    expect(drawn.words, `a word moved ${at}`).toStrictEqual(
      resting[index]?.drawn.words,
    );
    expectFramed(drawn, at);
  }
  await expectOnScreen(page, row);

  // Leave on a settled page, for the checks that run as the test ends.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.goto(link.url);
  await hydrated(page);
}

/**
The first post in Following whose author line has these words.
*/
function postSaying(said: string): SlowLink {
  return {
    url: "/feed",
    row: (on) =>
      on
        .locator("[data-part='post']")
        .filter({ has: on.locator("[data-part='author']").getByText(said) })
        .first(),
    press: (row) => row.locator("[data-part='author']"),
  };
}

test("a Settings row's label stays where it is while its page loads", async ({
  page,
}) => {
  await expectStill(page, {
    url: "/onboarding/settings",
    row: (on) =>
      on.locator("[data-part='settings-row']").filter({ hasText: "Account" }),
    press: (row) => row,
  });
});

test("the time on another runner's post stays where it is while the kit loads", async ({
  page,
  afterwards,
}) => {
  const rows = seeded();
  const viewerId = await feedUserId();
  afterwards(async () => {
    await removeSeeded(rows);
    await unfollowEveryone(viewerId);
  });
  const { username } = await seedFollowedPost(rows, viewerId);

  await expectStill(page, postSaying(username));
});

test("the time on your own post stays where it is while the kit loads", async ({
  page,
  afterwards,
}) => {
  const rows = seeded();
  const viewerId = await feedUserId();
  afterwards(async () => {
    await removeSeeded(rows);
    await unfollowEveryone(viewerId);
  });
  // Following has the viewer's own runs only once they follow someone.
  await seedFollowedPost(rows, viewerId);
  // Noon where the viewer is, so the run is today's whatever the clock.
  const zone = noonZoneAt(nowSeconds());
  afterwards(await moveToZone(viewerId, zone));
  await seedEntry(rows, {
    userId: viewerId,
    place: RUNNER_PLACE,
    startedAt: nowSeconds() - 5 * 3600,
    verdict: 0,
  });

  await expectStill(page, postSaying("You"));
});

test("a run's day on a profile stays where it is while the kit loads", async ({
  page,
  afterwards,
}) => {
  const rows = seeded();
  const viewerId = await feedUserId();
  afterwards(async () => {
    await removeSeeded(rows);
    await unfollowEveryone(viewerId);
  });
  await seedFollowedPost(rows, viewerId);
  const [runnerId] = rows.runners;
  if (runnerId === undefined) throw new Error("no runner was seeded");

  await expectStill(page, {
    url: `/feed/u/${runnerId}`,
    row: (on) => on.locator("[data-part='run-row']").first(),
    press: (row) => row.getByRole("link"),
  });
});

/**
 * Against the arrived page, not the page left: a tab turns bold as it is
 * pressed, which is a move of its own and not the wait's.
 */
test("a bar's tabs stay where they are while a tab's page loads", async ({
  page,
}) => {
  await page.goto("/feed");
  await hydrated(page);
  await fontsReady(page);
  const tabs = bar(page);

  const held = Promise.withResolvers<undefined>();
  await page.route("**/_serverFn/**", async (route) => {
    await held.promise;
    await route.continue();
  });
  await tabs.getByRole("link", { name: "Closet" }).click();
  await expect(tabs.locator(".breathe")).toHaveCount(2);
  const waiting = await drawnAtEach(page, tabs);

  held.resolve(undefined);
  await expect(page).toHaveURL(/\/closet/u);
  await expect(tabs.locator(".breathe")).toHaveCount(0);
  const arrived = await drawnAtEach(page, tabs);
  for (const [index, { at, drawn }] of waiting.entries()) {
    expect(drawn.words, `a tab moved ${at}`).toStrictEqual(
      arrived[index]?.drawn.words,
    );
    expectFramed(drawn, at);
  }
  await page.unrouteAll({ behavior: "wait" });
});
