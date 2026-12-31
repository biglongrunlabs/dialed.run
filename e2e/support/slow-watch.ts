/**
 * The in-page half of the slow network (#1252, design 503): reads the page
 * once a frame and says when a screen took back something it had shown.
 *
 * Everything `installWatcher` uses must live inside it: Playwright sends the
 * function's source, not its closure.
 */

/**
 * What the watcher looks for:
 *
 * - `back to waiting`: a block that had shown a value waits again (#1253);
 * - `flipped back`: a block's words changed, and then changed back (#1253);
 * - `rest before leaving`: a button stopped working, and only then did the
 *   page change (#1254);
 * - `failure flashed`: a failure came and went (#1251).
 *
 * Each only counts when nothing was pressed in between.
 */
export type Flaw =
  | "back to waiting"
  | "failure flashed"
  | "flipped back"
  | "rest before leaving";

export type Sighting = Readonly<{
  flaw: Flaw;
  page: string;
  /**
  The block, button or failure, and what it said.
  */
  what: string;
}>;

declare global {
  var __slowSaw: (sighting: Sighting) => Promise<void>;
  /**
   * Milliseconds since the page last drew something or was last pressed.
   */
  var __slowStillFor: (() => number) | undefined;
  /**
   * Starts the watch afresh: the test is about to act on the page.
   */
  var __slowActed: (() => void) | undefined;
}

export function installWatcher(origin: string): void {
  if (location.origin !== origin || globalThis.self !== globalThis.top) return;

  /**
   * What a block showed. `isBefore` marks what stood when the last press
   * came, which the page may well go back to.
   */
  interface Shown {
    readonly text: string;
    readonly isWaiting: boolean;
    readonly isBefore: boolean;
  }

  const BLOCKS =
    "[data-part], form, section[aria-label], section[aria-labelledby], [role=tabpanel], main, h1";
  // A control's own `aria-busy` answers the press. So do the tab bar's marks.
  const NOT_BLOCKS = "button, a, [data-part=tab-bar]";
  const WORKING_CONTROL = ":is(button, a)[aria-busy=true]";
  const FAILURES = "[data-part=failure-band], [data-part=system-state]";
  // A long list's later rows say nothing its first ones do not.
  const MOST_ALIKE = 20;
  // Outlives the document, for a button that rested as its page unloaded.
  const RESTED_KEY = "dialed-e2e-rested";

  const blocks = new Map<string, Shown[]>();
  const working = new Map<Element, string>();
  const rested = new Set<string>();
  /**
   * The failures on the page, and whether each stood before the last press.
   */
  const failures = new Map<string, boolean>();
  let page = location.pathname;
  let hasChanged = true;
  let stillSince = performance.now();

  const say = (flaw: Flaw, what: string): void => {
    void globalThis.__slowSaw({ flaw, page, what });
  };

  const nameOf = (element: Element): string =>
    (element.getAttribute("aria-label") ?? element.textContent)
      .replaceAll(/\s+/gu, " ")
      .trim()
      .slice(0, 80);

  const acted = (): void => {
    // What a press sets off takes a moment to show.
    stillSince = performance.now();
    rested.clear();
    for (const failure of failures.keys()) failures.set(failure, true);
    for (const [key, shown] of blocks) {
      blocks.set(
        key,
        shown.slice(-1).map((last) => ({ ...last, isBefore: true })),
      );
    }
  };

  const reportRested = (names: Iterable<string>): void => {
    for (const name of names) say("rest before leaving", name);
  };

  /**
   * The router changed the page. What is still drawn belongs to the old one,
   * so its failures may go.
   */
  const readPage = (): void => {
    if (location.pathname === page) return;
    reportRested(rested);
    rested.clear();
    page = location.pathname;
    blocks.clear();
    for (const failure of failures.keys()) failures.set(failure, true);
  };

  const readControls = (): void => {
    for (const [control, name] of working) {
      if (control.matches(`:root ${WORKING_CONTROL}`)) continue;
      working.delete(control);
      if (control.isConnected) rested.add(name);
    }
    for (const control of document.querySelectorAll(WORKING_CONTROL)) {
      if (!working.has(control)) working.set(control, nameOf(control));
    }
  };

  /**
   * Holds what a block shows now against all it has shown since the press.
   */
  const compare = (key: string, now: Shown): void => {
    const shown = blocks.get(key) ?? [];
    const isNow = (other: Shown): boolean =>
      other.isWaiting === now.isWaiting && other.text === now.text;
    const last = shown.at(-1);
    if (last === undefined) {
      blocks.set(key, [now]);
      return;
    }
    if (isNow(last)) return;
    blocks.set(key, [...shown, now]);
    if (last.isBefore) return;
    const from = last.text.slice(0, 80);
    const wasValue = from !== "" && !last.isWaiting;
    if (wasValue && now.isWaiting) {
      say("back to waiting", `${key}: ${from}`);
    }
    if (shown.some((one) => !one.isBefore && isNow(one))) {
      say("flipped back", `${key}: ${from} / ${now.text.slice(0, 80)}`);
    }
  };

  const readBlocks = (): void => {
    const counts = new Map<string, number>();
    for (const block of document.querySelectorAll<HTMLElement>(BLOCKS)) {
      if (block.matches(NOT_BLOCKS)) continue;
      const kind =
        block.dataset.part ??
        block.getAttribute("aria-label") ??
        block.getAttribute("role") ??
        block.tagName.toLowerCase();
      const count = (counts.get(kind) ?? 0) + 1;
      counts.set(kind, count);
      if (count > MOST_ALIKE) continue;
      compare(`${kind} ${String(count)}`, {
        text: block.textContent,
        isWaiting: block.getAttribute("aria-busy") === "true",
        isBefore: false,
      });
    }
  };

  const readFailures = (): void => {
    const drawn = new Set(
      Array.from(document.querySelectorAll(FAILURES), nameOf),
    );
    for (const [failure, isBefore] of failures) {
      if (drawn.has(failure)) continue;
      failures.delete(failure);
      if (!isBefore) say("failure flashed", failure);
    }
    for (const failure of drawn) {
      if (!failures.has(failure)) failures.set(failure, false);
    }
  };

  const read = (): void => {
    readPage();
    if (hasChanged) {
      hasChanged = false;
      readControls();
      readBlocks();
      readFailures();
    }
    requestAnimationFrame(read);
  };

  // `nameOf` leaves no line break in a name, so one parts them.
  reportRested(sessionStorage.getItem(RESTED_KEY)?.split("\n") ?? []);
  sessionStorage.removeItem(RESTED_KEY);
  globalThis.addEventListener("pagehide", () => {
    if (rested.size === 0) return;
    sessionStorage.setItem(RESTED_KEY, [...rested].join("\n"));
  });

  for (const press of ["pointerdown", "keydown", "input", "change", "click"]) {
    globalThis.addEventListener(press, acted, { capture: true });
  }
  Object.assign(globalThis, {
    __slowActed: acted,
    __slowStillFor: () => performance.now() - stillSince,
  });

  new MutationObserver(() => {
    hasChanged = true;
    stillSince = performance.now();
  }).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["aria-busy", "data-state", "hidden"],
  });
  requestAnimationFrame(read);
}
