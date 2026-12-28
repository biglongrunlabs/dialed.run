/**
 * Navigation types: the port of `NAV_TYPES` and `NAV` in `design/motion.js`.
 *
 * One law: **every navigation has a direction, and the direction is the
 * transition.** The type is read from the edge, never the destination, so this
 * is a table of `(from, to)` pairs: reaching the verdict from a notification
 * and from the attach step are different moves.
 *
 * Restated, not derived, because nothing in `src/` may import `design/`.
 * `test/lib/nav-types.test.ts` pins this table against the file.
 */

/**
 * The five types. There is no sixth — round 12's NEVER list says so
 * outright: _"If an edge isn't in NAV it isn't typed yet. Pick one of the
 * five by analogy, add the row, ship; never a sixth type."_
 */
export const NAV_TYPES = ["push", "rise", "swap", "panel", "cut"] as const;

export type NavType = (typeof NAV_TYPES)[number];

/**
 * One row of `NAV`.
 *
 * Patterns are written exactly as the generated route tree writes them, so
 * a row can be grepped against `src/routeTree.gen.ts`. A `$`-prefixed
 * segment matches any one segment; `*` matches any path at all.
 */
interface Edge {
  /**
  Where the runner is coming from. `*` is "anywhere".
  */
  readonly from: string | readonly string[];
  readonly to: string | readonly string[];
  readonly type: NavType;
  /**
   * This edge plays its type backwards.
   *
   * Only the flow's exit needs it, and it needs it because `rise` is one
   * type describing two moves: the flow rises in and drops out. Leaving
   * the flow is a *forward* navigation that plays the dismiss, so the
   * direction cannot be read from the history alone.
   */
  readonly reversed?: boolean;
}

/**
 * The four screens that render `FlowStep`. The import status screen is progress
 * on a job, a destination, so it is not here. `_PATHS` because `ui/FlowStep`'s
 * `LOG_FLOW` is another fact, the order of the three steps.
 */
const LOG_FLOW_PATHS = [
  "/runs/new",
  "/runs/manual",
  "/feed/attach/$runId",
  "/feed/verdict/$entryId",
] as const;

/**
 * Whether this path is a step of the log flow. Exported for the tab bar (R-80,
 * "the tab beneath stays selected"): two of the steps live under `/feed`, so
 * the path alone would light Feed however the runner got there.
 */
export function isLogFlowPath(pathname: string): boolean {
  return isAnyMatch(LOG_FLOW_PATHS, pathname);
}

/**
The four tabs. `+ Add` is a launcher and owns no seat (R-80).
*/
const TABS = ["/feed", "/closet", "/call", "/feed/me"] as const;

/**
 * Every edge this app can produce, at 390. **First match wins**, so the
 * specific rows come before the general ones. `viewTransitionTypes` derives
 * NAV's 620 and 1040 columns from these.
 *
 * No row is a `panel`: NAV's two at 390 are the retire confirm, which it marks
 * "not yet built", and Report / block, which is `ReportSheet`, not a route.
 *
 * Built on call, not at load (#1701): at module scope every mutant in the table
 * is static, and each re-runs every test that imports this file.
 */
function navRows(): readonly Edge[] {
  return [
    // NAV: "Sign in ↔ Sign up" — "Siblings, no hierarchy — neither is
    // 'forward'."
    { from: "/auth/login", to: "/auth/signup", type: "swap" },
    { from: "/auth/signup", to: "/auth/login", type: "swap" },

    // NAV: "First load (/) → Sign in", "Sign out → Sign in". First paint and
    // a session ending; stillness either way.
    { from: "/", to: "/auth/login", type: "cut" },

    // NAV: "S1 prompt → Verdict (A3)". A push although A3 is a flow step,
    // because this is the contract ruling on the edge rather than on the
    // screen: a notification takes you *to* the verdict, it does not resume a
    // flow you were in. Above the flow rows for that reason.
    {
      from: ["/notifications", "/feed/entry/$entryId"],
      to: "/feed/verdict/$entryId",
      type: "push",
    },

    // NAV: "+ Add (bar launcher) → Log a run (A1…Q)" — note, "Steps inside:
    // Log flow step". So the router does nothing between steps and
    // `ui/FlowStep` owns the move; the two would otherwise animate the same
    // navigation twice.
    { from: LOG_FLOW_PATHS, to: LOG_FLOW_PATHS, type: "cut" },

    // NAV: "Log flow end (P3) → where you were" — "The drop half of rise."
    //
    // **Typed by analogy, and flagged.** NAV's row says the flow drops back
    // to where you were; this app lands on the thing the flow just created
    // (the entry, or the run). One rule for the whole class rather than a
    // row per destination: the flow layer drops away, and what is revealed
    // is the result. See docs/designs/117-navigation-types.md, question 1.
    { from: LOG_FLOW_PATHS, to: "*", type: "rise", reversed: true },

    // NAV: "+ Add (bar launcher) → Log a run" and "Closet C → Add garment
    // (F)" — "Same rise as Log a run — both are 'put something in the
    // closet'." A flow is a task laid on top of where you were.
    { from: "*", to: [...LOG_FLOW_PATHS, "/closet/new"], type: "rise" },

    // NAV: "Tab bar → Feed / Closet / Call / You" — "Indicator slides. Content
    // cuts." The tab bar is a destination, not a journey.
    { from: "*", to: TABS, type: "cut" },

    // NAV: "Strava OAuth return → T2" — "A document load from another origin.
    // There is no outgoing screen; first-paint rules apply." Nothing to
    // build; the row exists so nobody later types it as a push.
    { from: "*", to: "/runs/strava-callback", type: "cut" },

    // Root is a redirect shim: animating it would play one move over the screen
    // it redirects to. The Desk's pages are destinations, as the tab bar's are,
    // and some re-read themselves with new search params. Not NAV rows; added
    // under the header's ownership rule.
    {
      from: "*",
      to: [
        "/",
        "/desk/runners",
        "/desk/review",
        "/desk/kit/$entryId",
        "/desk/access",
      ],
      type: "cut",
    },

    // The open web's pages (design 163, D-154): `/kit/<id>` and `/@handle`,
    // linked from each other with `reloadDocument`, since the root reads no
    // session there. A document load has no outgoing screen, so first-paint
    // rules apply, as for the Strava return above. Not a NAV row; added
    // under the header's ownership rule.
    { from: "*", to: ["/kit/$entryId", "/@{$handle}"], type: "cut" },

    // The pushes. Forward comes from the trailing edge, and back reverses it.
    // NAV, in order: "Closet C → Garment detail", "Garment detail → Edit
    // garment", "Feed X / Profile → Post detail", "Feed / Post → Someone's
    // profile", "Feed → Find runners", "Runs list → Run detail", "Import
    // status (T2/T3) → Run detail", "Bell → Notifications", "You G → Settings
    // index → detail", "Settings / Runs list / Onboarding → Strava (T1–T3)",
    // "Settings → Re-calibrate", "Onboarding O1 → O6".
    {
      from: "*",
      to: [
        "/closet/$itemId",
        "/closet/edit/$itemId",
        // A draft's F (design 319): a page forward from the drafts, as
        // Garment detail is from the closet. `/closet/$itemId` claims the
        // drafts themselves, `/closet/drafts`, a push from the closet's add.
        // Not a NAV row; added under the header's ownership rule.
        "/closet/drafts/$draftId",
        "/feed/entry/$entryId",
        // Change pieces (Round 65 · 380): a page forward from the entry, as
        // Edit garment is from its detail. Not a NAV row; added under the
        // header's ownership rule.
        "/feed/pieces/$entryId",
        // H, by handle (D-154; FEED-10). `/@handle` is the open web's
        // profile, reached by a document load, so it has no motion to type.
        "/feed/u/$handle",
        "/feed/search",
        "/runs",
        // Claims `/runs/strava` too: a param segment matches any one segment.
        // `/runs/new`, `/runs/manual` and `/runs/strava-callback` disagree, and
        // win by being earlier.
        "/runs/$runId",
        "/runs/import/$importId",
        "/notifications",
        "/onboarding/name",
        // Task 126: O0 is the first onboarding step (round 26 #7).
        "/onboarding/handle",
        // Claims `/account/username`, `/account/check-email` and
        // `/account/forgot` too, as `/runs/$runId` does above. Pushes by
        // analogy: NAV has no row for them.
        "/account/$section",
        // Task 126 (ACC-10): the export row's Download, a file the browser
        // saves (`reloadDocument download`) — no page is drawn, so no motion
        // runs; typed with its row's page so the table still covers it.
        "/account/export/$token",
        // Task 126 (ACC-5): `/join` goes straight on to Au2. With a `?code=`
        // it is an invite link, from the invite email or D7's Copy link;
        // without one, the landing page's "Create an account". Typed as
        // Au2's other forward steps.
        "/join",
        // Task 126 (ACC-13): the legal texts, from Au2's line, the
        // signed-out footer and Settings › About — a document opened
        // forward from wherever it is linked, typed by analogy (NAV has no
        // row for them: a design delta).
        "/privacy",
        "/terms",
        "/copyright",
        "/open-source",
        // #523: How it works, from Settings › Privacy's "How the guides are
        // made", read forward as the legal texts are.
        "/how-it-works",
        // Design 136: the removal request, from the signed-out footer.
        "/takedown",
        "/onboarding/calibrate",
        "/onboarding/taplist",
        "/onboarding/settings",
        "/onboarding/settings/$section",
        "/safety/blocked",
        "/onboarding/done",
      ],
      type: "push",
    },
  ];
}

/**
`/closet/$itemId` matches `/closet/abc`; `/@{$handle}` matches `/@maya`;
`*` matches anything.
*/
export function isRoutePath(pattern: string, pathname: string): boolean {
  if (pattern === "*") return true;
  const wanted = pattern.split("/");
  const got = pathname.split("/");
  // `String()` rather than a `??` default: the lengths are equal, so every
  // index is present, and a fallback would be a branch nothing can reach.
  return (
    wanted.length === got.length &&
    wanted.every((segment, index) =>
      isSegmentMatch(segment, String(got[index])),
    )
  );
}

/**
A `$`-prefixed segment is a route param and matches any one segment — but
not an empty one, or `/closet/` would read as a garment whose id is the
empty string. `@{$handle}` is TanStack's prefixed param (task 129,
FEED-10): the literal prefix, then a param that is again never empty, so
`/@` is nobody's profile.
*/
function isSegmentMatch(segment: string, got: string): boolean {
  if (segment.startsWith("$")) return got !== "";
  const param = segment.indexOf("{$");
  if (param === -1) return segment === got;
  const prefix = segment.slice(0, param);
  return got.startsWith(prefix) && got.length > prefix.length;
}

function isAnyMatch(
  patterns: string | readonly string[],
  pathname: string,
): boolean {
  return typeof patterns === "string"
    ? isRoutePath(patterns, pathname)
    : patterns.some((pattern) => isRoutePath(pattern, pathname));
}

/**
 * The row that claims this edge, or `undefined` for none.
 *
 * **A back navigation is looked up as the edge it is undoing.** The table is
 * written forwards, so `(/closet/g1 → /closet)` as written would find the tab
 * row and answer `cut`. Swapped, it finds the push that brought the runner.
 *
 * **`undefined` is not `cut`**, though both end up still: a `cut` row is a
 * ruling, and `undefined` says nobody has looked. `test/lib/nav-types.test.ts`
 * fails on a destination no row claims.
 */
function rowFor(from: string, to: string, isBack: boolean): Edge | undefined {
  const [start, end] = isBack ? [to, from] : [from, to];
  return navRows().find(
    (edge) => isAnyMatch(edge.from, start) && isAnyMatch(edge.to, end),
  );
}

export function navTypeFor(
  // Never `undefined`: a first paint has no outgoing screen, and
  // `viewTransitionTypes` answers that itself.
  from: string,
  to: string,
  isBack: boolean,
): NavType | undefined {
  // Same screen, new search params or hash: nothing moved, and that is a
  // ruling rather than an absence — hence `cut` and not `undefined`.
  return from === to ? "cut" : rowFor(from, to, isBack)?.type;
}

/**
 * The view-transition type names this edge activates, or `undefined` for no
 * transition at all: `cut` starts none, so the browser takes no snapshot.
 *
 * **At width every edge that moves is a `swap`** (#1739). NAV's 620 and 1040
 * columns are `swap`, `panel` or `cut`, and `cut` exactly where 390 is;
 * `test/lib/nav-types.test.ts` reads both facts out of `design/motion.js`.
 *
 * `panel` at width plays as `swap`. **A guess, pending Design 432 (#1751):** the
 * centred panels were withdrawn at width. `ui/motion.css` animates `nav-panel`
 * only under reduced motion, so typing it would play the browser's default
 * crossfade, which the NEVER list forbids.
 *
 * `reversed` and `isBack` cancel: going back into the verdict from the post it
 * made rises the flow again.
 *
 * No `nav-back` at width: swap is symmetric.
 *
 * `isWide` is the window at `BREAKPOINT.wide` or up.
 */
export function viewTransitionTypes(
  from: string | undefined,
  to: string,
  isBack: boolean,
  isWide: boolean,
  // Mutable, because that is the shape TanStack's `ViewTransitionOptions`
  // declares and it hands the array straight to `startViewTransition`.
): string[] | undefined {
  if (from === undefined || from === to) return undefined;

  // The row, not its type: `reversed` is on the row.
  const row = rowFor(from, to, isBack);
  if (row === undefined || row.type === "cut") return undefined;
  if (isWide) return ["nav-swap"];

  return (row.reversed ?? false) === isBack
    ? [`nav-${row.type}`]
    : [`nav-${row.type}`, "nav-back"];
}

/**
 * One end of a navigation, as much of it as the decision needs.
 *
 * Structural rather than TanStack's `ParsedLocation`, so this file imports
 * nothing and a test can build one by hand. `__TSR_index` is the
 * history index the router keeps on every entry; it is how "is this a back
 * navigation" is *read* rather than inferred from the table.
 */
interface NavLocation {
  readonly pathname: string;
  readonly state: { readonly __TSR_index: number };
}

/**
 * One location change, as the router hands it over. `viewTransitionTypesFor`
 * decides here, not in `src/router.tsx`, which no test can import.
 *
 * No outgoing location is a first paint, so it is answered before the history
 * indexes are compared.
 */
export interface NavChange {
  readonly fromLocation?: NavLocation | undefined;
  readonly toLocation: NavLocation;
}

export function viewTransitionTypesFor(
  { fromLocation, toLocation }: NavChange,
  isWide: boolean,
): string[] | false {
  return fromLocation === undefined
    ? false
    : (viewTransitionTypes(
        fromLocation.pathname,
        toLocation.pathname,
        toLocation.state.__TSR_index < fromLocation.state.__TSR_index,
        isWide,
      ) ?? false);
}
