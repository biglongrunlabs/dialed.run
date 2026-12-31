/**
 * The styling audit's screenshot hook (design 205). Off unless
 * `AUDIT_SHOTS` names a folder: then, every time the a11y fixture checks a
 * page, a screen state not seen before is shot at each of
 * `shotsFor`'s sizes, into `<AUDIT_SHOTS>/<route>/NN-<size>-<scheme>.png`, and
 * `index.jsonl` records which test reached it. The decisions are
 * `e2e/audit/shot-plan.ts`'s; this file only drives the page.
 *
 * The skill `styling-audit` says how to run a capture and read one.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import {
  describePart,
  indexLine,
  maxHeightFrom,
  routeOf,
  laneOf,
  SHOT_SIZES,
  ShotLedger,
  shotHeight,
  shotName,
  shotParts,
  shotsFor,
  sizeAt,
  slugOf,
  STATE_ATTRIBUTES,
  stateKey,
  type Shot,
} from "../audit/shot-plan";

const DIRECTORY = process.env.AUDIT_SHOTS;
const MAX_HEIGHT = maxHeightFrom(process.env.AUDIT_MAX_HEIGHT);

/**
 * Whether a capture is running, the test whose states are being shot, and,
 * for the audit's own specs, the one width they are shot at.
 */
export const audit: {
  isShooting: boolean;
  title: string;
  ownWidth: number | undefined;
} = { isShooting: false, title: "", ownWidth: undefined };

/**
Read once per worker, on the first shot, from the folder's index.
*/
const run: { ledger?: ShotLedger } = {};

function ledgerFor(directory: string): ShotLedger {
  if (run.ledger === undefined) {
    mkdirSync(directory, { recursive: true });
    const index = path.join(directory, "index.jsonl");
    run.ledger = new ShotLedger(
      existsSync(index) ? readFileSync(index, "utf8") : "",
    );
  }
  return run.ledger;
}

/**
The z-index the e2e pointer marker uses; it is hidden while shooting.
*/
const MARKER_Z = "2147483647";

interface PageState {
  pathname: string;
  search: string;
  parts: {
    parent: string;
    tag: string;
    slot: string;
    states: [string, string][];
  }[];
}

/**
Runs in the page: every visible element, as the state key sees it.
*/
function readState(attributes: readonly string[]): PageState {
  const parts: PageState["parts"] = [];
  for (const element of document.body.querySelectorAll("*")) {
    const style = getComputedStyle(element);
    const isHidden = style.display === "none" || style.visibility === "hidden";
    const isInsideIcon =
      element.tagName !== "svg" &&
      element.closest("script, style, svg") !== null;
    if (isHidden || isInsideIcon) continue;
    const data =
      element instanceof HTMLElement || element instanceof SVGElement
        ? element.dataset
        : undefined;
    parts.push({
      parent: element.parentElement?.tagName ?? "",
      tag: element.tagName,
      slot: data?.slot ?? data?.part ?? "",
      states: attributes
        .filter((name) => element.hasAttribute(name))
        .map((name): [string, string] => [
          name,
          element.getAttribute(name) ?? "",
        ]),
    });
  }
  return { pathname: location.pathname, search: location.search, parts };
}

async function twoFrames(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let count = 0; count < 2; count += 1) {
      await new Promise<void>((resolve) => {
        globalThis.requestAnimationFrame(() => {
          resolve();
        });
      });
    }
  });
}

/**
Hides or shows the pointer marker.
*/
async function markerVisibility(
  page: Page,
  visibility: "" | "hidden",
): Promise<void> {
  await page.evaluate(
    ({ z, value }) => {
      for (const element of globalThis.document.querySelectorAll<HTMLElement>(
        "body *",
      )) {
        if (element.style.zIndex === z) element.style.visibility = value;
      }
    },
    { z: MARKER_Z, value: visibility },
  );
}

/**
The document's height, and where each of its section headings starts.
*/
async function measure(
  page: Page,
): Promise<{ height: number; headings: number[] }> {
  return page.evaluate(() => ({
    height: globalThis.document.documentElement.scrollHeight,
    headings: Array.from(
      globalThis.document.querySelectorAll("h2"),
      (heading) =>
        Math.floor(heading.getBoundingClientRect().top + globalThis.scrollY),
    ),
  }));
}

/**
One size and scheme of a state: a file, or several for a tall page.
*/
async function shootOne(
  page: Page,
  shot: Shot,
  fileOf: (part: number) => string,
): Promise<string[]> {
  const size = SHOT_SIZES[shot.size];
  await page.emulateMedia({ colorScheme: shot.scheme });
  await page.setViewportSize(size);
  await twoFrames(page);
  await markerVisibility(page, "hidden");
  const { height: tall } = await measure(page);
  const height = shotHeight(tall, size.height, MAX_HEIGHT);
  if (height !== size.height) {
    await page.setViewportSize({ width: size.width, height });
    await twoFrames(page);
  }
  if (tall <= MAX_HEIGHT) {
    const file = fileOf(1);
    await page.screenshot({ path: file, animations: "disabled" });
    return [file];
  }
  // Measured again: a viewport this tall can move what is sized by it.
  const grown = await measure(page);
  const files: string[] = [];
  for (const part of shotParts(grown.height, MAX_HEIGHT, grown.headings)) {
    const file = fileOf(files.length + 1);
    await page.screenshot({
      path: file,
      animations: "disabled",
      fullPage: true,
      clip: { x: 0, y: part.y, width: size.width, height: part.height },
    });
    files.push(file);
  }
  return files;
}

/**
 * What a shot disturbs and the test may be about to read: the window's
 * size, the colour scheme it emulates, the scroll and the focus. A control
 * hidden at one of the shot widths loses the focus it had.
 */
async function hold(page: Page) {
  const viewport = page.viewportSize() ?? SHOT_SIZES.desk;
  const held = await page.evaluateHandle(() => ({
    focused: globalThis.document.activeElement,
    isDark: globalThis.matchMedia("(prefers-color-scheme: dark)").matches,
    x: globalThis.scrollX,
    y: globalThis.scrollY,
  }));
  const isDark = await held.evaluate((before) => before.isDark);
  return { viewport, held, isDark };
}

async function restore(
  page: Page,
  { viewport, held, isDark }: Awaited<ReturnType<typeof hold>>,
): Promise<void> {
  try {
    await page.emulateMedia({ colorScheme: isDark ? "dark" : "light" });
    await page.setViewportSize(viewport);
    await twoFrames(page);
    await markerVisibility(page, "");
    await held.evaluate(({ focused, x, y }) => {
      globalThis.scrollTo(x, y);
      if (
        focused instanceof HTMLElement &&
        focused !== globalThis.document.activeElement
      ) {
        focused.focus({ preventScroll: true });
      }
    });
    await held.dispose();
  } catch {
    // The page closed or navigated under the shot; nothing is left to
    // restore.
  }
}

function isSameOrigin(page: Page, appOrigin: string): boolean {
  try {
    return new URL(page.url()).origin === appOrigin;
  } catch {
    return false;
  }
}

/**
 * Shoots the page's current state if it is new. A no-op without
 * `AUDIT_SHOTS`, on another origin, or while a shot is already running.
 */
export async function auditShot(page: Page, appOrigin: string): Promise<void> {
  if (
    DIRECTORY === undefined ||
    DIRECTORY === "" ||
    audit.isShooting ||
    page.isClosed() ||
    !isSameOrigin(page, appOrigin)
  )
    return;
  audit.isShooting = true;
  const { ownWidth } = audit;
  const isOwnWidth = ownWidth !== undefined;
  let before: Awaited<ReturnType<typeof hold>> | undefined;
  try {
    const state = await page.evaluate(readState, STATE_ATTRIBUTES);
    const { width } = page.viewportSize() ?? SHOT_SIZES.desk;
    // The end-of-test checks resize the page: another width's run has it.
    if (ownWidth !== undefined && sizeAt(width) !== sizeAt(ownWidth)) return;
    const screen = routeOf(state.pathname, state.search);
    const route = isOwnWidth ? laneOf(screen, width) : screen;
    const key = stateKey(
      route,
      state.parts.map((part) => describePart(part)),
    );
    const number = ledgerFor(DIRECTORY).claim(route, key);
    if (number === undefined) return;
    before = await hold(page);
    const folder = path.join(DIRECTORY, slugOf(route));
    mkdirSync(folder, { recursive: true });
    const files: string[] = [];
    for (const shot of shotsFor(screen, width, isOwnWidth)) {
      files.push(
        ...(await shootOne(page, shot, (part) =>
          path.join(folder, shotName(number, shot, part)),
        )),
      );
    }
    appendFileSync(
      path.join(DIRECTORY, "index.jsonl"),
      indexLine({
        key,
        route,
        url: page.url(),
        test: audit.title,
        width,
        files,
      }),
    );
  } catch {
    // The page navigated or closed under the shot; the next state is taken.
  } finally {
    if (before !== undefined) await restore(page, before);
    audit.isShooting = false;
  }
}
