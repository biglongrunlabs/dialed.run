import { Link } from "@tanstack/react-router";
import type { JSX } from "react";

import {
  uiGroupFor,
  uiGroupLabels,
  type TempUnit,
  type UiGroup,
} from "../../../lib/contracts";
import type { GarmentType } from "../../../lib/contracts/garment-fields";
import { normalizeIdentity } from "../../../lib/normalize";
import { worksAtForms } from "../../../lib/contracts/measures";
import { Dot, dotted, Dotted, Mono, RailCard, Spoken } from "../../../ui";
import { garmentLabel } from "../../../lib/garment-label";
import { runsLabel } from "../../../lib/runs-label";
import { photoUrlFor } from "../photo-url";
import type { ClosetItemView } from "../service";

/**
 * The mono line under a row's name: runs worn, then its standing. "8/9
 * dialed" is voiced "8 of 9 runs dialed", since a screen reader would say
 * "eight slash nine"; nothing is said that is not drawn. Retired is the
 * tag at the right, not here.
 */
function RecordLine({
  view,
  tempUnit,
}: Readonly<{
  view: ClosetItemView;
  tempUnit: TempUnit;
}>): JSX.Element {
  const summary = view.performance?.summary;
  const worn = runsLabel(summary?.runCount ?? 0);
  // `summary === undefined` is tested here so `summary` is narrowed below.
  if (summary === undefined || summary.verdictCount === 0) {
    return <Spoken {...dotted(worn, "No verdict yet")} />;
  }
  const dialed = String(summary.dialedCount);
  const range =
    view.tempRange === undefined
      ? undefined
      : worksAtForms(view.tempRange, tempUnit);
  return (
    <>
      {worn}
      <Dot />
      <span aria-hidden="true">
        {`${dialed}/${String(summary.verdictCount)} dialed`}
      </span>
      <span className="sr-only">
        {`${dialed} of ${runsLabel(summary.verdictCount)} dialed`}
      </span>
      {range === undefined ? undefined : (
        <>
          {" "}
          <Spoken {...range} />
        </>
      )}
    </>
  );
}

/**
 * Whether a piece is the one being typed: brand and name the same once
 * normalised as products normalise them, so "janji  rover half-zip" is
 * the Janji Rover Half-zip already in the closet. Nothing matches until a
 * name is typed.
 */
function isSameName(
  view: ClosetItemView,
  typed: { brand: string; name: string },
): boolean {
  const name = normalizeIdentity(typed.name);
  return (
    name !== "" &&
    normalizeIdentity(view.item.name) === name &&
    normalizeIdentity(view.item.brand ?? "") === normalizeIdentity(typed.brand)
  );
}

function flagsOf(
  view: ClosetItemView,
  typed: { brand: string; name: string },
): string[] {
  return [
    isSameName(view, typed) ? "Same name" : undefined,
    // The word alone: a date with it takes more than half a 390 row.
    view.item.retired ? "Retired" : undefined,
  ].filter((flag) => flag !== undefined);
}

function Row({
  view,
  typed,
  tempUnit,
}: Readonly<{
  view: ClosetItemView;
  typed: { brand: string; name: string };
  tempUnit: TempUnit;
}>): JSX.Element {
  const photo = photoUrlFor(view.item);
  const flags = flagsOf(view, typed);
  return (
    <li className="flex items-center gap-3 border-t border-hairline pt-3">
      {photo === undefined ? (
        <span
          data-part="thumb"
          data-state="no-photo"
          aria-hidden="true"
          className="photo-hatch size-12 shrink-0 rounded-field"
        />
      ) : (
        <img
          data-part="thumb"
          src={photo}
          alt=""
          className="size-12 shrink-0 rounded-field object-cover"
        />
      )}
      {/* The name and the meta never wrap beside the tag. */}
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span data-part="name" className="truncate text-body font-semibold">
          {garmentLabel({
            name: view.item.name,
            brand: view.item.brand,
            isGeneric: view.isGeneric,
          })}
        </span>
        <Mono step="sm" className="truncate text-label">
          <RecordLine view={view} tempUnit={tempUnit} />
        </Mono>
      </span>
      {flags.length === 0 ? undefined : (
        // Ink, not a hue: hue means verdict, and a match is not one.
        <Mono step="xs" className="ml-auto shrink-0 text-ink">
          <Dotted parts={flags} />
        </Mono>
      )}
    </li>
  );
}

/**
The most pieces the card lists; with more than this in use, a link opens the group.
*/
const SHOWN = 5;

type EditedPiece = Readonly<
  Pick<ClosetItemView["item"], "category" | "layer" | "retired">
>;

/**
 * How many pieces C shows on this group, retired off as it opens
 * (CLOSET-01, R56·248: "it never counts what the closet won't show"):
 * the group's pieces in use, and the piece being edited when it is one.
 */
function shownOnC(
  pieces: readonly ClosetItemView[],
  group: UiGroup,
  edited: EditedPiece | undefined,
): number {
  const inUse = pieces.filter((view) => !view.item.retired).length;
  const isEditedShown =
    edited !== undefined &&
    !edited.retired &&
    uiGroupFor(edited.category, edited.layer) === group;
  return inUse + Number(isEditedShown);
}

interface AlreadyInClosetProps {
  /**
  The picked type, if one is.
  */
  type?: GarmentType | undefined;
  /**
  The group the form's piece would be filed in, as screen C files it.
  */
  group: UiGroup;
  /**
  That group's every piece, in Round 55 · 193's order; absent when the
  group has none.
  */
  pieces: readonly ClosetItemView[] | undefined;
  /**
   * The piece being edited as it is stored, which `pieces` leaves out
   * (Round 54 · 168.2) and C still shows: counted in See all while it is
   * in use and filed in this group (CLOSET-01). Absent on add.
   */
  edited?: EditedPiece | undefined;
  /**
  What the form holds now, for `SAME NAME`.
  */
  typed: { brand: string; name: string };
  tempUnit: TempUnit;
}

/**
 * Round 56 · 248: under the five, "See all 12 in Tops", which opens C on
 * that group, counting what C shows there. Under six the card already
 * shows them all, and there is no link.
 */
function SeeAllLink({
  total,
  group,
}: Readonly<{ total: number; group: UiGroup }>) {
  if (total <= SHOWN) return;
  return (
    <Link
      to="/closet"
      search={{ group }}
      data-part="more"
      className="target flex w-full items-center border-t border-hairline text-body font-bold text-action"
    >
      {`See all ${String(total)} in ${uiGroupLabels()[group]}`}
    </Link>
  );
}

/**
 * F at the desk's one rail card (round 26 #10): what is already in the
 * closet in the group the piece being added would be filed in, so a
 * runner about to add a second Rover Half-zip sees the first. Read-only,
 * and the rows do not link: a link would lead away from a half-filled
 * form over a glance.
 *
 * **By group** (Round 56 · 248): the card draws from C's group, filed
 * the same way, so a top worn as an outer layer is in Outer for both. A
 * picked type only sorts its pieces first; it never filters. Round 40 C4
 * draws the title as a heading, in sentence case, not the rail's mono.
 */
export function AlreadyInCloset({
  type,
  group,
  pieces,
  edited,
  typed,
  tempUnit,
}: Readonly<AlreadyInClosetProps>): JSX.Element {
  const label = uiGroupLabels()[group];
  return (
    <RailCard
      // The dot drawn, a comma said (owner, 2026-12-10, #1639).
      title={<Dotted parts={["Already in your closet", label]} />}
      isHeading
    >
      {/* A group is absent rather than empty: closetNearby lists only a
          group that has pieces. */}
      {pieces === undefined ? (
        // Round 40 C4: the heading stays; this line replaces the rows.
        // It names the group, as the heading does (#1785): the card lists
        // a whole group, so a picked type's plural said "No half-zips
        // yet." to a runner editing their only one, which `pieces` leaves
        // out. "Other" is true on Add and on Edit alike. The owner's words
        // (2026-12-24).
        <p className="m-0 text-body text-quiet">
          {`No other pieces in ${label}.`}
        </p>
      ) : (
        <>
          <ul role="list" className="m-0 flex list-none flex-col gap-3 p-0">
            {typeFirst(pieces, type)
              .slice(0, SHOWN)
              .map((view) => (
                <Row
                  key={view.item.id}
                  view={view}
                  typed={typed}
                  tempUnit={tempUnit}
                />
              ))}
          </ul>
          <SeeAllLink total={shownOnC(pieces, group, edited)} group={group} />
        </>
      )}
    </RailCard>
  );
}

/**
 * A picked type's pieces first, the rest after, each in the order given:
 * a stable sort, so the type sorts and never filters (Round 56 · 248).
 * Pieces in use stay ahead of retired ones, as Round 55 · 193 has them,
 * so a retired piece never takes the row of one See all would count.
 */
function typeFirst(
  pieces: readonly ClosetItemView[],
  type: GarmentType | undefined,
): ClosetItemView[] {
  // A stored type is a string or null and no pick is undefined, so with
  // nothing picked no piece matches and the order stands.
  const ofType = (view: ClosetItemView): number =>
    Number(Object.is(view.item.type, type));
  return pieces.toSorted(
    (a, b) =>
      Number(a.item.retired) - Number(b.item.retired) || ofType(b) - ofType(a),
  );
}
