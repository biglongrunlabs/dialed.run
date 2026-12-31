import { Link } from "@tanstack/react-router";
import type { JSX } from "react";

import {
  audienceWord,
  defaultUnits,
  verdictLabel,
} from "../../../../lib/contracts";
import { measuredLine } from "../../../../lib/contracts/measures";
import { precipWord } from "../../../../lib/contracts/temperature";
import { clockLabel, monthDayLabel } from "../../../../lib/dates";
import {
  Bracketed,
  dotted,
  Icon,
  Mono,
  MONO_CASED_CLASS,
  Spoken,
  Dot,
  Dotted,
} from "../../../../ui";
import type { DeskKit as Kit, DeskKitPhoto } from "../desk-kit";
import { kitBackLink, type KitOriginSearch } from "./kit-origin";
import { PhotoSection } from "./OtherPhotos";
import { reviewPhotoSrc } from "./review-photo-src";

/**
 * Where review left a kit, in the band's words.
 */
const STATE_WORD = {
  ok: "live",
  hidden_pending_review: "hidden pending review",
  removed: "removed",
} as const satisfies Record<Kit["moderationStatus"], string>;

/**
 * A kit as an operator opens it from Review or a removal request, whatever
 * its audience or state: `/feed/entry/$entryId` sends an operator away from
 * a private or hidden kit, as it does any runner.
 *
 * Read-only: the actions stay on the row the operator came from, which the
 * back link returns to. The id is selectable because the takedown form
 * takes it.
 */
export function DeskKit({
  kit,
  origin = {},
}: Readonly<{
  kit: Kit | undefined;
  origin?: KitOriginSearch | undefined;
}>): JSX.Element {
  return (
    <section data-part="desk-kit" className="flex flex-col gap-6">
      <BackLink origin={origin} />
      <h1 className="sr-only">{kitTitle(kit)}</h1>
      {kit === undefined ? (
        <p className="m-0 text-body">No kit has this id. It may be deleted.</p>
      ) : (
        <KitBody kit={kit} />
      )}
    </section>
  );
}

/**
 * The way back to the row the operator came from ("Back to the report",
 * "Back to the request"), or to Review with no origin.
 */
function BackLink({
  origin,
}: Readonly<{ origin: KitOriginSearch }>): JSX.Element {
  const { label, ...anchor } = kitBackLink(origin);
  return (
    <Link
      to="/desk/review"
      {...anchor}
      className="target inline-flex items-center gap-2 self-start text-ink no-underline"
    >
      <Icon name="back" size={20} />
      <span className="text-body underline underline-offset-4">{label}</span>
    </Link>
  );
}

function KitBody({ kit }: Readonly<{ kit: Kit }>): JSX.Element {
  return (
    <>
      {/* One bordered strip, the run line close under it. Padded above and
          below, so a line that wraps on a phone has room too. */}
      <div className="flex flex-col gap-2">
        <span
          data-part="kit-band"
          className={`flex flex-wrap items-center gap-x-2 border border-hairline px-3 py-2 ${MONO_CASED_CLASS.sm}`}
        >
          <Runner handle={kit.handle} runnerId={kit.runnerId} />
          <span className="uppercase">
            <Dot />
            <Dotted
              parts={[
                audienceWord[kit.audience],
                STATE_WORD[kit.moderationStatus],
              ]}
            />
          </span>
        </span>
        <RunLine kit={kit} />
      </div>
      {kit.moderationStatus === "removed" ? (
        <p data-part="kit-photos" className="m-0 text-body">
          Removed. Photos deleted.
        </p>
      ) : (
        <PhotoSection part="kit-photos" level={2} title={photosTitle(kit)}>
          <KitList
            empty="No photos on this kit."
            className="m-0 flex list-none flex-wrap gap-3 p-0"
            items={kit.photos.map((photo) => (
              <KitPhoto key={photo.id} photo={photo} />
            ))}
          />
        </PhotoSection>
      )}
      <span data-part="kit-verdict" className="text-body">
        {verdictLabel(kit.verdict) ?? "No verdict"}
      </span>
      <PhotoSection part="kit-garments" level={2} title="Garments">
        <KitList
          empty="No garments on this kit."
          className="m-0 flex list-none flex-col gap-1 p-0"
          items={kit.garments.map((garment) => (
            <li key={garment.id} className="text-body">
              <Dotted
                parts={[garment.name, garment.brand, garment.category].filter(
                  (part) => part !== undefined,
                )}
              />
            </li>
          ))}
        />
      </PhotoSection>
      {kit.caption === undefined ? undefined : (
        <p data-part="kit-caption" className="m-0 text-body break-words">
          {kit.caption}
        </p>
      )}
      <span data-part="kit-id" className="text-muted select-all">
        <Mono step="xs">{kit.id}</Mono>
      </span>
    </>
  );
}

function KitList({
  empty,
  className,
  items,
}: Readonly<{
  empty: string;
  className: string;
  items: readonly JSX.Element[];
}>): JSX.Element {
  return items.length === 0 ? (
    <span className="text-micro text-quiet">{empty}</span>
  ) : (
    <ul role="list" className={className}>
      {items}
    </ul>
  );
}

/**
 * The dot drawn, a comma said (#1639 A9).
 */
function photosTitle(kit: Kit): Readonly<{ shown: string; said: string }> {
  return dotted("Photos", String(kit.photos.length));
}

/**
 * Whose kit, by @handle and a link to them in Runners (D8); by account id
 * when they have no handle.
 */
function Runner({
  handle,
  runnerId,
}: Readonly<{ handle: string | undefined; runnerId: string }>): JSX.Element {
  if (handle === undefined) return <span>{runnerId}</span>;
  return (
    <Link
      to="/desk/runners"
      search={{ query: handle, filter: "all" }}
      className="target -my-3 py-3 text-ink"
    >
      {`@${handle}`}
    </Link>
  );
}

function kitTitle(kit: Kit | undefined): string {
  if (kit === undefined) return "Kit";
  const whose = kit.handle === undefined ? kit.runnerId : `@${kit.handle}`;
  return `Kit by ${whose}`;
}

/**
 * When, and in what: `NOV 4 · 7:12 AM · 41° · DAMP`, the time in the run's
 * zone and the feels-like in the operator's unit. No city: no run stores a
 * place. Nothing for a run since deleted.
 */
function RunLine({ kit }: Readonly<{ kit: Kit }>): JSX.Element | undefined {
  const { run } = kit;
  if (run === undefined) return undefined;
  const line = measuredLine(
    [
      [{ kind: "word", word: monthDayLabel(run.startedAt, run.timeZone) }],
      [{ kind: "word", word: clockLabel(run.startedAt, run.timeZone) }],
      ...(run.feelsLikeC === undefined
        ? []
        : [[{ kind: "temp", tempC: run.feelsLikeC } as const]]),
      ...(run.moisture === undefined
        ? []
        : [[{ kind: "word", word: precipWord()[run.moisture] } as const]]),
    ],
    // The line has no distance; the operator's temperature unit is all
    // it reads.
    { temp: kit.tempUnit, distance: defaultUnits().distance },
  );
  return (
    <span data-part="kit-run" className="text-muted uppercase">
      <Mono step="sm">
        <Spoken {...line} />
      </Mono>
    </span>
  );
}

/**
 * One photo, its id beneath it. The alt is the id, so a list of
 * them is not one name read over and over.
 */
function KitPhoto({ photo }: Readonly<{ photo: DeskKitPhoto }>): JSX.Element {
  return (
    <li className="flex flex-col gap-1">
      <img
        src={reviewPhotoSrc(photo.photoKey)}
        alt={photo.id}
        className="h-32 w-auto border border-hairline"
      />
      <span className="text-quiet select-all">
        <Mono step="sm">{photo.id}</Mono>
      </span>
      {photo.screenStatus === "pass" ? undefined : (
        <span className="text-micro uppercase">
          <Bracketed>{`screening: ${photo.screenStatus}`}</Bracketed>
        </span>
      )}
    </li>
  );
}
