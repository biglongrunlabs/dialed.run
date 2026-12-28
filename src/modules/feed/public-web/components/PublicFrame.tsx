import { Link } from "@tanstack/react-router";
import { Fragment, useEffect, useState } from "react";
import type { JSX, ReactNode } from "react";

import {
  MARKETING_INVITE_URL,
  MARKETING_ORIGIN,
} from "../../../../lib/marketing";
import {
  ACTION_PILL_UNTIL_WIDE,
  BAR_INK_PILL,
  Dotted,
  Icon,
  Mono,
  Page,
} from "../../../../ui";
import { SignedOutFrame } from "../../../../ui/SignedOutFrame";

/**
 * What the open web's pages share (round 41 #86c, #86d, #86f): `/kit/<id>`
 * and `/@handle`, and their not-public twins, for anyone, signed in or
 * not.
 *
 * **One page for every viewer** (D-154). The server renders the signed-out
 * page, always, so the edge can keep it; only the top bar's right slot and
 * the invite block differ for a signed-in viewer, and both are filled in
 * the browser, after load, from a session check the route hands in.
 *
 * Every link that leaves these pages reloads the document: the app's root
 * reads the session on every other page (`lib/open-web`), and a page that
 * was rendered without one must not carry "nobody" into them.
 */

/**
The route's session check: the root's own `signedInQuery`.
*/
export type AskSignedIn = () => Promise<{ signedIn: boolean }>;

/**
 * Whether anyone is signed in, asked once the page is in the browser:
 * `false` on the server and until the answer comes, and if the question
 * fails, which leaves the signed-out page — the one that was cached.
 */
export function useSignedInAfterLoad(ask: AskSignedIn): {
  isSignedIn: boolean;
} {
  const [isSignedIn, setIsSignedIn] = useState(false);
  useEffect(() => {
    void (async () => {
      try {
        const { signedIn } = await ask();
        setIsSignedIn(signedIn);
      } catch {
        // Nothing to say: the signed-out page is a whole page.
      }
    })();
  }, [ask]);
  return { isSignedIn };
}

// The way into the app, for a signed-in viewer: the ink pill in the
// frame's bar (R55·176), 44 as every pill in a bar is (R62·347.1).
const INTO_APP_CLASS = `target ${BAR_INK_PILL} no-underline`;
const FOOT_LINK_CLASS =
  "target inline-flex items-center text-muted underline underline-offset-4";
// The invite card's pill: `ACTION_PILL` (R61·334.1) below 720, hugging its
// words (R62·347.3, which supersedes R41's full width), and the ink pill
// from 720, where the bar shows the pink one (R62·343).
const INVITE_PILL_CLASS = `target ${ACTION_PILL_UNTIL_WIDE} no-underline`;
const WHAT_IS_CLASS =
  "target inline-flex items-center self-start font-semibold text-cold-text underline underline-offset-4";
const CROSS_LINK_CLASS = "font-bold text-ink underline underline-offset-4";

/**
 * Where "Open in the app" (or "Look in the app") goes: the app's own page
 * of the kit or of the runner, which runs its own check. Built from the
 * URL, never from what the page read.
 */
export type AppPage =
  { readonly entryId: string } | { readonly handle: string };

function IntoApp({
  page,
  label,
}: Readonly<{ page: AppPage; label: string }>): JSX.Element {
  return "entryId" in page ? (
    <Link
      to="/feed/entry/$entryId"
      params={{ entryId: page.entryId }}
      reloadDocument
      data-part="bar-actions"
      className={INTO_APP_CLASS}
    >
      {label}
    </Link>
  ) : (
    <Link
      to="/feed/u/$handle"
      params={{ handle: page.handle }}
      reloadDocument
      data-part="bar-actions"
      className={INTO_APP_CLASS}
    >
      {label}
    </Link>
  );
}

/**
 * The body's measure: the column alone, or — with a rail — DS1's two
 * columns at the desk, the page measure wide. Each class list written out
 * whole, so the unknown-class lint can read it.
 */
const MEASURE = {
  column: "mx-auto w-full max-w-column flex-1",
  split:
    "mx-auto w-full max-w-column flex-1 desk:grid desk:max-w-page desk:grid-cols-[minmax(0,var(--container-column))_minmax(0,1fr)] desk:grid-rows-[auto_1fr] desk:items-start desk:gap-x-6 desk:px-6",
} as const;

/**
 * One content edge: gutters belong to the page, never a column. On the phone
 * each part keeps the bar's 20; from 720 the measure or the split's own
 * padding is the gutter, so a part adds none.
 */
const PART_GUTTER = "px-5 wide:px-0";

function reportOf(
  page: AppPage,
  origin: string,
): { label: string; location: string } {
  return "entryId" in page
    ? { label: "Report this kit", location: `${origin}/kit/${page.entryId}` }
    : { label: "Report this profile", location: `${origin}/@${page.handle}` };
}

/**
 * The page's one `<h1>`, and what sits above (`kicker`) and beside it. In the
 * frame, so no page draws a second.
 */
interface FrameHeading {
  readonly text: ReactNode;
  readonly className: string;
  readonly kicker?: ReactNode;
  readonly beside?: ReactNode;
}

/**
 * What a page shows once it knows whether anyone is signed in: the frame
 * asks (`askSignedIn`) and hands the answer to whatever is drawn for it.
 */
type ForViewer = (isSignedIn: boolean) => ReactNode;

interface PublicFrameProps {
  /**
  The kit or the runner the page is at, from its URL.
  */
  readonly page: AppPage;
  /**
   * Where a public page lives, which makes it one: the bar offers "Open in
   * the app" and the foot a Report link with the page's own address,
   * handed to `/takedown` prefilled. Absent on a not-public page, whose bar
   * offers "Look in the app" and whose foot has nothing to report.
   */
  readonly origin?: string;
  readonly askSignedIn: AskSignedIn;
  readonly heading: FrameHeading;
  /**
   * Beside the column at the desk (DS1's rail), under it on the phone.
   * Absent, the page is the column alone, with no gap where it would be.
   */
  readonly rail?: ReactNode;
  /**
  What closes the page, after the rail on the phone, under the column at the desk.
  */
  readonly closing?: ForViewer;
  readonly children: ForViewer;
}

/**
 * The frame every public page wears: the one signed-out frame (R55·176),
 * reloading the document on every way out; the column under its heading
 * (a `Page`); the rail and closing when there are any; and the page's own
 * Report link at the foot of its body. A signed-in viewer sees the way
 * into the app in the bar, in place of Log in and Request access.
 */
export function PublicFrame(props: PublicFrameProps): JSX.Element {
  const { page, origin, askSignedIn, heading, rail, children } = props;
  const report = origin === undefined ? undefined : reportOf(page, origin);
  const { isSignedIn } = useSignedInAfterLoad(askSignedIn);
  const closing = props.closing?.(isSignedIn);
  return (
    <SignedOutFrame
      reloadDocument
      intoApp={
        isSignedIn ? (
          <IntoApp
            page={page}
            label={origin === undefined ? "Look in the app" : "Open in the app"}
          />
        ) : undefined
      }
    >
      <main className={rail === undefined ? MEASURE.column : MEASURE.split}>
        <Page width="column">
          <header className="flex flex-col gap-3">
            {heading.kicker}
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h1 className={heading.className}>{heading.text}</h1>
              {heading.beside}
            </div>
          </header>
          {children(isSignedIn)}
        </Page>
        {rail === undefined ? undefined : (
          <div
            data-part="rail"
            className={`flex flex-col gap-6 ${PART_GUTTER} pb-8 desk:row-span-2 desk:py-8`}
          >
            {rail}
          </div>
        )}
        {closing === undefined ? undefined : (
          <div className={`${PART_GUTTER} pb-8 desk:col-start-1`}>
            {closing}
          </div>
        )}
        {report === undefined ? undefined : (
          <p
            data-part="public-foot"
            className={`m-0 ${PART_GUTTER} pb-8 text-small desk:col-start-1`}
          >
            <Link
              to="/takedown"
              search={{ location: report.location }}
              reloadDocument
              className={FOOT_LINK_CLASS}
            >
              {report.label}
            </Link>
          </p>
        )}
      </main>
    </SignedOutFrame>
  );
}

/**
 * What a public page of a runner or of their kit is handed by its route:
 * the page's own `origin` (for the Report link) and the route's session
 * check, with the page's own data beside them.
 */
export type OpenWebPageProps<Data extends object> = Readonly<
  Data & { origin: string; askSignedIn: AskSignedIn }
>;

/**
 * The frame for a page at a runner's own address: the heading is always
 * `@handle`, in the page's `headingClassName`, with `beside` after it.
 */
export function RunnerFrame({
  handle,
  headingClassName,
  beside,
  ...frame
}: Omit<PublicFrameProps, "heading"> &
  Readonly<{
    handle: string;
    headingClassName: string;
    beside?: ReactNode;
  }>): JSX.Element {
  return (
    <PublicFrame
      {...frame}
      heading={{
        text: <BreakableHandle handle={handle} />,
        className: headingClassName,
        beside,
      }}
    />
  );
}

/**
 * `@handle`, breaking only after an underscore, by a `<wbr>`. Drawn for the
 * eye and said once, whole, because a screen reader reads the pieces between
 * the breaks as separate runs.
 */
function BreakableHandle({ handle }: Readonly<{ handle: string }>) {
  return (
    <>
      <span aria-hidden="true">
        @
        {handle.split("_").map((part, index) => (
          // A part's place is part of its identity: two can share a name.
          <Fragment key={`${String(index)}:${part}`}>
            {index === 0 ? undefined : (
              <>
                _<wbr />
              </>
            )}
            {part}
          </Fragment>
        ))}
      </span>
      <span className="sr-only">{`@${handle}`}</span>
    </>
  );
}

/**
 * A titled, ruled list of named pieces, with their count, on `/kit/<id>` and
 * `/@handle`, or nothing when there are none. `level` is the heading's place
 * in its page. Two pieces can share a name, so the key carries the place too.
 *
 * A long group folds with `<details>`, not a script, since these pages are
 * cached and work without one: `"after-five"` shows five, then "+ N more" (a
 * group of six shows all six); `"all"` is one line until opened.
 */
export function PieceSection<Piece extends { readonly name: string }>({
  title,
  level,
  pieces,
  itemClassName,
  row,
  fold,
}: Readonly<{
  title: string;
  level: 2 | 3;
  pieces: readonly Piece[];
  itemClassName: string;
  row: (piece: Piece) => ReactNode;
  fold?: "after-five" | "all" | undefined;
}>): JSX.Element | undefined {
  if (pieces.length === 0) return;
  const Heading = level === 2 ? "h2" : "h3";
  const heading = (
    <Heading className="m-0">
      <Mono step="xs" className="text-muted">
        {/* The dot drawn, a comma said. */}
        <Dotted parts={[title, String(pieces.length)]} />
      </Mono>
    </Heading>
  );
  const list = (shown: readonly Piece[]) => (
    <PieceList pieces={shown} itemClassName={itemClassName} row={row} />
  );
  if (fold === "all") {
    return (
      <details data-part="piece-fold" className="group">
        <summary className={FOLD_SUMMARY_CLASS}>
          {heading}
          <Icon name="forward" size={16} className={FOLD_CHEVRON_CLASS} />
        </summary>
        {list(pieces)}
      </details>
    );
  }
  const isFolded = fold === "after-five" && pieces.length > FOLD_AFTER + 1;
  const first = isFolded ? pieces.slice(0, FOLD_AFTER) : pieces;
  return (
    <section className="flex flex-col">
      <div className="pb-2">{heading}</div>
      {list(first)}
      {isFolded ? (
        <details data-part="piece-more">
          <summary className={MORE_SUMMARY_CLASS}>
            {`+ ${String(pieces.length - FOLD_AFTER)} more`}
          </summary>
          {list(pieces.slice(FOLD_AFTER))}
        </details>
      ) : undefined}
    </section>
  );
}

/**
 * How many pieces a folding group shows before "+ N more" (R55·218d).
 */
const FOLD_AFTER = 5;

const FOLD_SUMMARY_CLASS =
  "target flex cursor-pointer list-none items-center justify-between border-y border-hairline [&::-webkit-details-marker]:hidden";
const FOLD_CHEVRON_CLASS = "text-muted group-open:rotate-90";
const MORE_SUMMARY_CLASS =
  "target inline-flex cursor-pointer list-none items-center pt-2 text-body font-bold text-cold-text [&::-webkit-details-marker]:hidden";

function PieceList<Piece extends { readonly name: string }>({
  pieces,
  itemClassName,
  row,
}: Readonly<{
  pieces: readonly Piece[];
  itemClassName: string;
  row: (piece: Piece) => ReactNode;
}>): JSX.Element {
  return (
    <ul
      role="list"
      className="m-0 flex list-none flex-col border-t border-hairline p-0"
    >
      {pieces.map((piece, index) => (
        <li key={`${String(index)}:${piece.name}`} className={itemClassName}>
          {row(piece)}
        </li>
      ))}
    </ul>
  );
}

/**
 * The pitch, for the signed out only. Sign-up is by invite, so the primary
 * asks for access on the marketing site; a code goes to `/join`.
 */
export function Invite() {
  return (
    // R55·219, R41: an ink card (dark on a light page, the panel on a
    // dark one, as every ink block is), the pill, then the
    // code's cross-link.
    <section
      data-part="invite"
      data-ground="ink"
      className="flex flex-col gap-3 rounded-card bg-ground p-5 text-ink"
    >
      <h2 className="m-0 font-display text-title">Wear what worked.</h2>
      <p className="m-0 text-body">
        dialed.run keeps what you wore on each run and how it felt, then tells
        you what to wear when that weather comes around again.
      </p>
      <a href={MARKETING_INVITE_URL} className={INVITE_PILL_CLASS}>
        Request access
      </a>
      <p data-part="cross-link" className="m-0 text-small">
        Have a code?{" "}
        <Link
          data-target="inline"
          to="/join"
          reloadDocument
          className={CROSS_LINK_CLASS}
        >
          Create an account
        </Link>
      </p>
    </section>
  );
}

/**
 * Any public path's not-public page: the same whatever the reason, built from
 * the URL and nothing else, never saying what this one was. The id or handle
 * is not echoed; only "Look in the app" uses it, and that page runs its own
 * check.
 */
export function NotPublicPage({
  page,
  askSignedIn,
}: Readonly<{ page: AppPage; askSignedIn: AskSignedIn }>): JSX.Element {
  const line =
    "entryId" in page
      ? "A kit shows here only while the runner who logged it keeps it public."
      : "A profile shows here only when its runner makes it public.";
  return (
    <PublicFrame
      page={page}
      askSignedIn={askSignedIn}
      heading={{
        text: "Nothing to see at this link",
        className: "m-0 font-display text-display uppercase",
        // Drawn for the eye: a reader's main opens on the heading, not
        // on "404" (#1126).
        kicker: (
          <Mono step="xs" className="text-muted" isUnheard>
            404
          </Mono>
        ),
      }}
    >
      {() => (
        <section
          data-part="not-public"
          className="flex flex-col items-start gap-3"
        >
          <p className="m-0 text-body">{line}</p>
          <a href={MARKETING_ORIGIN} className={WHAT_IS_CLASS}>
            What is dialed.run?
          </a>
        </section>
      )}
    </PublicFrame>
  );
}
