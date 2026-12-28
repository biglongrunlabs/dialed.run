import { Link } from "@tanstack/react-router";
import type { JSX, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import {
  garmentCategoryLabels,
  uiGroupLabels,
  uiGroups,
  type DistanceUnit,
  type TempUnit,
  type UiGroup,
} from "../../../lib/contracts";
import { mileageForms, worksAtForms } from "../../../lib/contracts/measures";
import {
  Bracketed,
  Dot,
  Dotted,
  Icon,
  Mono,
  PhoneBell,
  ROW_CLASS,
  Spoken,
  useListMotion,
} from "../../../ui";
import { garmentLabel } from "../../../lib/garment-label";
import { runsLabel } from "../../../lib/runs-label";
import { isPhotoBeingChecked, photoUrlFor } from "../photo-url";
import { compareMostDialed, tileBadges, type TileBadge } from "../badges";
import { filterViews, railCounts, typeCounts, worksAtSpan } from "../filters";
import { closetSearch, type ClosetSearch } from "../inputs";
import {
  garmentTypeOf,
  type GarmentType,
} from "../../../lib/contracts/garment-fields";
import { garmentTypeLabels } from "../type-labels";
import type { ClosetItemView, ClosetListing } from "../service";
import { ClosetFilters, coverageWords } from "./ClosetFilters";
import { ClosetSortControl } from "./ClosetSort";
import { useIsRowFull } from "./grid-tail";
import { worksAtLabel } from "./WorksAt";

function itemLabel(view: ClosetItemView): string {
  return garmentLabel({
    name: view.item.name,
    brand: view.item.brand,
    isGeneric: view.isGeneric,
  });
}

const itemKey = (view: ClosetItemView): string => view.item.id;

/**
 * The flat grid's order: every active piece, then every retired one; within
 * each, the UI groups in screen C's order, then the order the rows came.
 */
function gridOrder(items: readonly ClosetItemView[]): ClosetItemView[] {
  return items.toSorted(
    (a, b) =>
      Number(a.item.retired) - Number(b.item.retired) ||
      uiGroups.indexOf(a.uiGroup) - uiGroups.indexOf(b.uiGroup),
  );
}

/**
 * SORT: MOST DIALED: still active before retired, then `compareMostDialed`;
 * pieces it holds equal keep the group order.
 */
function mostDialedOrder(items: readonly ClosetItemView[]): ClosetItemView[] {
  return gridOrder(items).toSorted(
    (a, b) =>
      Number(a.item.retired) - Number(b.item.retired) ||
      compareMostDialed(a.performance?.summary, b.performance?.summary),
  );
}

function badgesOf(visible: readonly ClosetItemView[]) {
  return tileBadges(
    visible.map((view) => ({
      id: view.item.id,
      retired: view.item.retired,
      summary: view.performance?.summary,
    })),
  );
}

function piecesHeading(count: number): string {
  return count === 1 ? "1 piece" : `${String(count)} pieces`;
}

/**
 * Adding a garment is always the grid's last cell: after the last tile when
 * that row has room, else a dashed row of its own across the grid, as in an
 * empty closet.
 */
const ADD_CLASS =
  "target flex h-full items-center justify-center gap-2 rounded-tile border border-dashed border-hairline-2 p-3 text-body font-bold text-ink no-underline";

/**
 * The Add cell's class: its own row when the last row is full, and not
 * drawn while every tile on screen is leaving. The collapse folds the rows
 * away, so the cell would ride up into the first cell; the motion doctrine
 * gives it no move of its own, so it waits for the new tiles.
 */
function addClass(isRow: boolean, isEmptying: boolean): string | undefined {
  if (isEmptying) return isRow ? "invisible col-span-full" : "invisible";
  return isRow ? "col-span-full" : undefined;
}

function AddTile({
  isRow,
  isEmptying,
}: Readonly<{ isRow: boolean; isEmptying: boolean }>): JSX.Element {
  return (
    <li data-part="add" className={addClass(isRow, isEmptying)}>
      <Link
        to="/closet/new"
        className={isRow ? `${ADD_CLASS} min-h-14` : ADD_CLASS}
      >
        <Icon name="add" />
        Add a piece
      </Link>
    </li>
  );
}

/**
 * What is said in place of a tile's `[CHECKING]`, whose brackets are hidden
 * from assistive tech. The tag names a state, not an audience: private
 * means other runners (D-121).
 */
export const CHECKING_NAME =
  "Being checked, other runners can't see this photo";

function tileWord(view: ClosetItemView): string {
  const type = garmentTypeOf(view.item.type);
  return type === undefined
    ? garmentCategoryLabels[view.item.category]
    : garmentTypeLabels[type];
}

/**
 * The tile's well: always square, so a mixed grid keeps its rows. With no
 * photo it is the hatch, with the piece's type in it, or its category while
 * its product has named none. That word is hidden from assistive tech,
 * since the tile's link names the piece.
 */
function TilePhoto({
  view,
  badge,
}: Readonly<{
  view: ClosetItemView;
  badge: TileBadge | undefined;
}>): JSX.Element {
  const photo = photoUrlFor(view.item);
  return (
    <span
      data-part="tile-photo"
      data-state={photo === undefined ? "no-photo" : "photo"}
      className={`relative order-first flex aspect-square w-full items-center justify-center ${photo === undefined ? "photo-hatch" : "bg-photo"}`}
    >
      {photo === undefined ? (
        <span
          data-part="tile-word"
          aria-hidden="true"
          className="font-display text-heading text-muted uppercase"
        >
          {tileWord(view)}
        </span>
      ) : (
        <img
          src={photo}
          alt=""
          className="absolute inset-0 size-full object-cover"
        />
      )}
      <TileTags view={view} badge={badge} />
    </span>
  );
}

/**
`[READING]` is a piece saved while its link was still being read, until the read is done.
*/
function TileTags({
  view,
  badge,
}: Readonly<{
  view: ClosetItemView;
  badge: TileBadge | undefined;
}>): JSX.Element | undefined {
  const isChecking = isPhotoBeingChecked(view.item);
  const hasTag =
    isChecking || view.isGeneric || view.item.retired || view.reading;
  if (!hasTag && badge === undefined) return;
  return (
    <span
      data-part="tile-tags"
      className="absolute top-2 right-2 left-2 flex flex-wrap gap-1"
    >
      <TileBadgePill badge={badge} />
      {view.isGeneric ? (
        <TilePill>
          <Bracketed step="xs">Generic</Bracketed>
        </TilePill>
      ) : undefined}
      {view.item.retired ? (
        <TilePill>
          <Bracketed step="xs" className="font-semibold text-ink">
            Retired
          </Bracketed>
        </TilePill>
      ) : undefined}
      {view.reading ? (
        <TilePill part="reading-tag">
          <Bracketed step="xs">Reading</Bracketed>
        </TilePill>
      ) : undefined}
      {isChecking ? (
        <TilePill part="checking-tag">
          <span aria-hidden="true">
            <Bracketed step="xs">Checking</Bracketed>
          </span>
          <span className="sr-only">{CHECKING_NAME}</span>
        </TilePill>
      ) : undefined}
    </span>
  );
}

/**
Board C's badges. RETIRE? is pink because pink is action, and this is one the closet suggests.
*/
const TILE_BADGE = {
  mostDialed: { label: "Most dialed", className: "bg-hi-viz" },
  retire: { label: "Retire?", className: "bg-action" },
} as const satisfies Record<TileBadge, { label: string; className: string }>;

function TileBadgePill({
  badge,
}: Readonly<{ badge: TileBadge | undefined }>): JSX.Element | undefined {
  if (badge === undefined) return;
  const { label, className } = TILE_BADGE[badge];
  return (
    <span
      data-part="tile-badge"
      className={`rounded-pill px-2 py-1 text-accent-ink ${className}`}
    >
      <Mono step="xs">{label}</Mono>
    </span>
  );
}

/**
One of board C's pills on a tile's photo: chalk ground, so it reads on any photo, muted unless its tag says otherwise.
*/
function TilePill({
  part,
  children,
}: Readonly<{
  part?: string;
  children: ReactNode;
}>): JSX.Element {
  return (
    <span
      data-part={part}
      className="rounded-pill bg-ground px-2 py-1 text-muted"
    >
      {children}
    </span>
  );
}

/**
 * The tile's record (board C, Round 55 · 189): how often the piece was
 * dialed, with how far it has run once that rounds to a whole unit
 * ("3/17 DIALED · 109 MI"), then the range it works at when it has one. Drawn "8/9
 * DIALED", said "8 of 9 runs dialed", as F's record line says it (a11y
 * judgment audit, 2026-11-04). A piece never judged says so: "No runs
 * yet" before its first run, "No verdict yet" after it. A piece with no
 * range prints nothing in the range slot, which keeps its height (R58·273):
 * "Untested" is the rail's word, not the tile's.
 */
function TileRecord({
  view,
  tempUnit,
  distanceUnit,
}: Readonly<{
  view: ClosetItemView;
  tempUnit: TempUnit;
  distanceUnit: DistanceUnit;
}>): JSX.Element {
  const summary = view.performance?.summary;
  const miles =
    summary === undefined
      ? undefined
      : mileageForms(summary.mileageM, distanceUnit);
  const range =
    view.tempRange === undefined
      ? undefined
      : worksAtForms(view.tempRange, tempUnit);
  return (
    <>
      <span data-part="tile-record" className="text-muted">
        <Mono step="xs">
          <DialedCount summary={summary} />
          {miles === undefined ? undefined : (
            <>
              <Dot />
              <Spoken {...miles} />
            </>
          )}
        </Mono>
      </span>
      {/* **Muted, never teal**: teal means *dialed*, a verdict, and a
          working range is not one. */}
      {range === undefined ? (
        // The empty slot holds its height with a space at the line's own
        // step, so every row is one height.
        <span
          data-part="tile-range"
          data-state="empty"
          aria-hidden="true"
          className="invisible"
        >
          <Mono step="xs">{"\u{A0}"}</Mono>
        </span>
      ) : (
        <span data-part="tile-range" className="text-muted">
          <Bracketed step="xs">
            <Spoken {...range} />
          </Bracketed>
        </span>
      )}
    </>
  );
}

function DialedCount({
  summary,
}: Readonly<{
  summary: NonNullable<ClosetItemView["performance"]>["summary"] | undefined;
}>): JSX.Element {
  if (summary === undefined) return <>No runs yet</>;
  if (summary.verdictCount === 0) return <>No verdict yet</>;
  const dialed = String(summary.dialedCount);
  const judged = String(summary.verdictCount);
  return (
    <>
      <span aria-hidden="true">{`${dialed}/${judged} dialed`}</span>
      <span className="sr-only">{`${dialed} of ${runsLabel(summary.verdictCount)} dialed`}</span>
    </>
  );
}

interface TileProps {
  view: ClosetItemView;
  /**
  Board C's computed badge, when the piece earns one in this view.
  */
  badge: TileBadge | undefined;
  tempUnit: TempUnit;
  distanceUnit: DistanceUnit;
}

/**
 * One garment's tile. A retired tile is the same tile, with no dimming:
 * retired is a fact, not a disabled state. The photo sits above the name on
 * screen but after it in the markup (`order-first`), so the link's
 * accessible name still starts with what the piece is called.
 */
function Tile({
  view,
  badge,
  tempUnit,
  distanceUnit,
}: Readonly<TileProps>): JSX.Element {
  return (
    <Link
      to="/closet/$itemId"
      params={{ itemId: view.item.id }}
      className="target row-press flex h-full flex-col overflow-hidden rounded-tile border border-hairline bg-panel no-underline"
    >
      <span className="flex flex-col gap-1 p-3">
        {/* Round 55 · 187: two lines, always reserved, so every tile is one
            height and the record lines line up; a longer name ends in an
            ellipsis and is still said whole, as the link's name. */}
        <span
          data-part="tile-name"
          className="line-clamp-2 text-body font-semibold [min-block-size:2lh]"
        >
          {itemLabel(view)}
        </span>
        <TileRecord
          view={view}
          tempUnit={tempUnit}
          distanceUnit={distanceUnit}
        />
      </span>
      <TilePhoto view={view} badge={badge} />
    </Link>
  );
}

interface TilesProps {
  items: readonly ClosetItemView[];
  badges: ReadonlyMap<string, TileBadge>;
  tempUnit: TempUnit;
  distanceUnit: DistanceUnit;
}

/**
 * Renders `shown` rather than `items`, so a tile that has stopped matching
 * stays on screen while it folds shut, and the rest reflow into the space.
 */
function Tiles({
  items,
  badges,
  tempUnit,
  distanceUnit,
}: Readonly<TilesProps>): JSX.Element {
  const { shown, leaving, listRef } = useListMotion(items, itemKey);
  // The tiles on screen, not the filter's: Add keeps its shape beside the
  // old ones until the new are drawn.
  const isRowFull = useIsRowFull(listRef, shown.length);
  const isEmptying =
    shown.length > 0 && shown.every((view) => leaving.has(view.item.id));
  return (
    <ul
      role="list"
      ref={listRef}
      data-part="grid"
      // Two fixed tracks on the phone: two 180px tracks and the gap do not
      // fit 358px, so auto-fill alone gives one.
      className="isolate m-0 grid list-none grid-cols-2 gap-3 p-0 wide:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]"
    >
      {shown.map((view) => (
        // A leaving tile folds below its link's 44px, so it is no longer a
        // target: `inert` takes it out of focus and taps while it goes.
        <li
          key={view.item.id}
          className={ROW_CLASS}
          data-leaving={leaving.has(view.item.id) ? "true" : undefined}
          inert={leaving.has(view.item.id)}
        >
          <Tile
            view={view}
            badge={badges.get(view.item.id)}
            tempUnit={tempUnit}
            distanceUnit={distanceUnit}
          />
        </li>
      ))}
      <AddTile isRow={isRowFull} isEmptying={isEmptying} />
    </ul>
  );
}

export interface ClosetGridProps {
  listing: ClosetListing;
  /**
  The runner's unit: every range on the screen is in it.
  */
  tempUnit: TempUnit;
  distanceUnit: DistanceUnit;
  search?: ClosetSearch | undefined;
  /**
  The rail's hydrated navigation, to the whole next search; the route's
  to wire. Without it every filter works as it does before hydration.
  */
  onSearch?: ((next: ClosetSearch) => void) | undefined;
  /**
  Open with retired pieces shown. Set after retiring one, so the runner
  lands on the piece still present and marked, rather than on a grid it
  has just vanished from.
  */
  initialShowRetired?: boolean | undefined;
  /**
   * The piece a delete just took away, for round 26 #3's landing:
   * "{name} deleted." in the screen's status line.
   */
  deleted?: string | undefined;
}

const NO_SEARCH: ClosetSearch = {};

/**
 * Everything the screen shows, from the rows, the retired switch and the
 * search: the rail counts what the switch admits (not narrowed by the
 * other filters), and the grid shows what every filter leaves.
 */
export function closetScreen(
  listing: ClosetListing,
  isRetiredShown: boolean,
  search: ClosetSearch,
) {
  const admitted = listing.items.filter(
    (view) => isRetiredShown || !view.item.retired,
  );
  const filtered = filterViews(admitted, {
    group: search.group,
    type: search.type,
    fromC: search.from,
    toC: search.to,
    coverage: search.coverage,
  });
  const visible =
    search.sort === "dialed" ? mostDialedOrder(filtered) : gridOrder(filtered);
  return {
    visible,
    badges: badgesOf(visible),
    counts: railCounts(admitted),
    types:
      search.group === undefined
        ? undefined
        : typeCounts(admitted, search.group),
    span: worksAtSpan(admitted),
    retiredCount: listing.items.filter((view) => view.item.retired).length,
    isFiltered:
      search.group !== undefined ||
      search.type !== undefined ||
      search.coverage !== undefined ||
      search.from !== undefined ||
      search.to !== undefined,
  };
}

/**
 * The heading's parts: `47 pieces`, or `14 · Tops` once a group is set, or
 * `3 · Half-zip` once a type is. One rule for every group, since "Hands /
 * head" has no plural.
 */
export function closetHeading(
  count: number,
  group: UiGroup | undefined,
  type?: GarmentType,
): readonly string[] {
  if (group === undefined) return [piecesHeading(count)];
  const label =
    type === undefined ? uiGroupLabels()[group] : garmentTypeLabels[type];
  return [String(count), label];
}

/**
 * Board C's `FILTERED: [34–58°] · COVERED`, while WORKS AT or COVERAGE
 * is set. GROUP is not in it: the heading already says that one.
 */
function FilteredLine({
  search,
  tempUnit,
}: Readonly<{ search: ClosetSearch; tempUnit: TempUnit }>) {
  const range = worksAtLabel(search, tempUnit);
  const { coverage } = search;
  if (range === undefined && coverage === undefined) return;
  return (
    <p data-part="filtered" className="m-0 text-label">
      <Mono step="xs">Filtered: </Mono>
      {range === undefined ? undefined : (
        <Bracketed step="xs">
          <Spoken {...range} />
        </Bracketed>
      )}
      {range === undefined || coverage === undefined ? undefined : (
        <Mono step="xs">
          <Dot />
        </Mono>
      )}
      {coverage === undefined ? undefined : (
        <Mono step="xs">{coverageWords[coverage]}</Mono>
      )}
    </p>
  );
}

/**
The filters matched nothing. One link clears them all; the Add tile stays.
*/
function NoMatches({ onClear }: Readonly<{ onClear: () => void }>) {
  return (
    <p data-part="no-matches" className="m-0 text-body text-quiet">
      Nothing in your closet matches these filters.{" "}
      <Link
        to="/closet"
        activeOptions={{ exact: true }}
        onClick={onClear}
        // Underlined: inside a sentence, colour alone does not say "link".
        data-target="inline"
        className="text-ink underline"
      >
        Clear filters
      </Link>
    </p>
  );
}

/**
 * After Clear filters, focus goes to the heading, so a screen reader hears
 * the new count. Armed by the click, spent when the new search arrives: the
 * heading is stale until then.
 */
function useFocusAfterClear(search: ClosetSearch) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const armedRef = useRef(false);
  useEffect(() => {
    if (!armedRef.current) return;
    armedRef.current = false;
    // Equivalent without `?.`: the h1 is drawn on every render, so the ref
    // is always set by the time an effect runs. The `?.` is the type's.
    // Stryker disable next-line OptionalChaining
    headingRef.current?.focus();
  }, [search]);
  return {
    headingRef,
    arm: () => {
      armedRef.current = true;
    },
  };
}

/**
The switch's accessible name at every width.
*/
const showRetired = (count: number): string =>
  `Show retired (${String(count)})`;

/**
 * In the heading row from 720 up, at the chip row's end below it. Two
 * copies, each `hidden` on the other side of 720, so one is drawn or heard.
 */
const RETIRED_SWITCH_SPOT = {
  heading: {
    className:
      "hidden cursor-pointer items-center gap-2 text-body font-semibold wide:flex",
    label: showRetired,
  },
  chips: {
    className:
      "flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap text-body font-semibold wide:hidden",
    label: (count: number) => `Retired (${String(count)})`,
  },
} as const;

function RetiredSwitch({
  spot,
  count,
  isOn,
  onToggle,
}: Readonly<{
  spot: keyof typeof RETIRED_SWITCH_SPOT;
  count: number;
  isOn: boolean;
  onToggle: (isOn: boolean) => void;
}>) {
  const { className, label } = RETIRED_SWITCH_SPOT[spot];
  return (
    <label data-part="retired-switch" className={`target ${className}`}>
      {label(count)}
      {/* It changes the view the moment it moves, so a switch. */}
      <input
        type="checkbox"
        role="switch"
        // "Retired (N)", the phone's label, does not say what it does.
        aria-label={showRetired(count)}
        className="control-switch"
        checked={isOn}
        onChange={(event) => {
          onToggle(event.target.checked);
        }}
      />
    </label>
  );
}

/**
 * Board C's nudge, "14 OF 15 pieces are still generic. Name the ones you
 * reach for." It counts the pieces the grid is showing, as the heading
 * does, so the two never disagree under a filter or with retired pieces
 * hidden (C-13, N1-05).
 */
function GenericNudge({
  visible,
}: Readonly<{ visible: readonly ClosetItemView[] }>) {
  const generic = visible.filter((view) => view.isGeneric).length;
  if (generic === 0) return;
  return (
    <p data-part="generic-nudge" className="m-0 text-small text-quiet">
      <Mono>
        {generic} of {visible.length}
      </Mono>{" "}
      {generic === 1
        ? "pieces is still generic. Name it if you reach for it."
        : "pieces are still generic. Name the ones you reach for."}
    </p>
  );
}

const PAGE_CLASS =
  "mx-auto flex w-full max-w-page flex-col gap-6 px-4 py-6 wide:px-6";

/**
 * The sentence a delete leaves, written after mount rather than rendered
 * with the page: a status region announces what changes in it, and a
 * sentence that arrives with the region itself is never read out.
 */
function useDeletedStatus(deleted: string | undefined): string {
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (deleted !== undefined) setSaid(`${deleted} deleted.`);
  }, [deleted]);
  return said;
}

/**
 * Screen C: the grid, with its filters as a rail beside it at desk and as
 * chips above it below desk.
 *
 * **An empty closet** keeps one heading, `[ NOTHING IN HERE YET ]` in the
 * count's place, one line and the Add tile. It has no switch and no
 * filters: there is nothing to show or narrow.
 */
export function ClosetGrid({
  listing,
  initialShowRetired = false,
  deleted,
  tempUnit,
  distanceUnit,
  search: routed = NO_SEARCH,
  onSearch,
}: Readonly<ClosetGridProps>) {
  // The router merges a route's parsed search over the raw query, so a GET
  // from WORKS AT's form still carries `lowest`, `highest` and `unit` here,
  // and links would bring a cleared span back. Parsing again keeps the
  // Celsius and drops them.
  const search = closetSearch({ ...routed });
  const [isRetiredShown, setRetiredShown] = useState(initialShowRetired);
  const said = useDeletedStatus(deleted);
  const screen = closetScreen(listing, isRetiredShown, search);
  const focus = useFocusAfterClear(search);
  // `totalCount`, not the visible rows: a closet holding only retired
  // pieces is not empty, and "add what you run in most" to someone with a
  // full closet reads as data loss.
  const isEmpty = listing.totalCount === 0;
  // Only when there is something to show: a switch that changes nothing
  // is a dead control.
  const retiredSwitch = (spot: keyof typeof RETIRED_SWITCH_SPOT) =>
    screen.retiredCount > 0 ? (
      <RetiredSwitch
        spot={spot}
        count={screen.retiredCount}
        isOn={isRetiredShown}
        onToggle={setRetiredShown}
      />
    ) : undefined;
  const filters = {
    search,
    counts: screen.counts,
    types: screen.types,
    span: screen.span,
    tempUnit,
    onSearch,
  };

  return (
    // The closet is the column rule's exception: its grid is on
    // MEASURE.page. No rail track in an empty closet, where it would still
    // cost its gap.
    <div
      className={
        isEmpty
          ? PAGE_CLASS
          : `${PAGE_CLASS} desk:grid desk:grid-cols-[max-content_minmax(0,1fr)] desk:grid-rows-[auto_1fr] desk:items-start desk:gap-x-8`
      }
    >
      {/* The heading before the rail in the DOM, so moving by heading
          reaches the h1 before the rail's h2s. The `1fr` row takes the
          rail's height, so a tall rail never pushes the tiles down. */}
      <div className="flex min-w-0 flex-col gap-6 desk:col-start-2 desk:row-start-1">
        {/* `sr-only` while empty rather than hidden: out of the column's
            gap, and still in the accessibility tree, so the sentence that
            arrives is announced. */}
        <p role="status" className="m-0 text-body empty:sr-only">
          {said}
        </p>
        <div className="flex flex-col gap-2">
          <div
            data-part="grid-header"
            className="flex items-center justify-between gap-3"
          >
            <h1
              ref={focus.headingRef}
              tabIndex={-1}
              className="m-0 font-display text-title"
            >
              {/* The count alone does not say which page this is. */}
              <span className="sr-only">Closet, </span>
              {isEmpty ? (
                <Bracketed>Nothing in here yet</Bracketed>
              ) : (
                <Dotted
                  parts={closetHeading(
                    screen.visible.length,
                    search.group,
                    search.type,
                  )}
                />
              )}
            </h1>
            <div className="flex items-center gap-3">
              {retiredSwitch("heading")}
              <PhoneBell gutter={16} />
            </div>
          </div>
          <FilteredLine search={search} tempUnit={tempUnit} />
          {isEmpty ? (
            <p className="m-0 text-body text-quiet">
              Add what you run in most. Three pieces is enough to start.
            </p>
          ) : undefined}
          {isEmpty ? undefined : (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <GenericNudge visible={screen.visible} />
              <ClosetSortControl search={search} onSearch={onSearch} />
            </div>
          )}
        </div>
      </div>
      {isEmpty ? undefined : (
        <div className="hidden desk:col-start-1 desk:row-span-2 desk:row-start-1 desk:block desk:border-r desk:border-hairline desk:pr-6">
          <ClosetFilters variant="rail" {...filters} />
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-6 desk:col-start-2 desk:row-start-2">
        {isEmpty ? undefined : (
          <div className="desk:hidden">
            <ClosetFilters
              variant="chips"
              {...filters}
              chipRowEnd={retiredSwitch("chips")}
            />
          </div>
        )}
        {screen.isFiltered && screen.visible.length === 0 ? (
          <NoMatches onClear={focus.arm} />
        ) : undefined}
        <Tiles
          items={screen.visible}
          badges={screen.badges}
          tempUnit={tempUnit}
          distanceUnit={distanceUnit}
        />
      </div>
    </div>
  );
}
