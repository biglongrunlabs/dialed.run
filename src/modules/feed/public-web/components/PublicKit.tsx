import type { JSX } from "react";

import {
  Dotted,
  GarmentWords,
  Mono,
  Spoken,
  VerdictChip,
  WeatherAttribution,
} from "../../../../ui";
import { ProductLink } from "../../../../ui/ProductLink";
import type { PublicKit, PublicPiece } from "../public-kit-shape";

import { PhotoPager } from "../../entries/components/PhotoPager";
import {
  Invite,
  PieceSection,
  RunnerFrame,
  type OpenWebPageProps,
} from "./PublicFrame";

/**
 * The open web's kit, `/kit/<id>`, in the frame every public page wears
 * (`PublicFrame`, which also has its not-public twin). No Useful, follow or
 * comment, signed in or not.
 */

/**
 * `/kit/<id>` for a public kit. The photos are D's pager, served from the
 * public bucket (D-153), with no delete: nobody owns anything on the open
 * web's page.
 *
 * `origin` is where the page lives, for the link Report this kit hands
 * `/takedown`: the route's, so the server's page and the browser's agree.
 */
export function PublicKitPage({
  kit,
  ...frame
}: OpenWebPageProps<{ kit: PublicKit }>): JSX.Element {
  return (
    <RunnerFrame
      {...frame}
      page={{ entryId: kit.entryId }}
      handle={kit.handle}
      headingClassName="m-0 text-body font-semibold wrap-anywhere"
      beside={
        <Mono step="xs" className="text-muted">
          {kit.day}
        </Mono>
      }
    >
      {(isSignedIn) => (
        <>
          <PhotoPager
            photoKeys={kit.photos ?? []}
            deletePhoto={undefined}
            srcOf={servedAsIs}
          />
          <Conditions kit={kit} />
          <Stats kit={kit} />
          <Pieces pieces={kit.pieces} />
          {kit.conditions?.isProviders === true ? (
            <WeatherAttribution />
          ) : undefined}
          {isSignedIn ? undefined : <Invite />}
        </>
      )}
    </RunnerFrame>
  );
}

/**
A public photo's URL is already where it is served.
*/
function servedAsIs(url: string): string {
  return url;
}

/**
 * Feels-like and sky in TYPE.display — the measured word teal, as teal
 * always means measured conditions — beside the verdict's chip in its T2
 * hue, captioned FEELS LIKE · SKY. A kit with no conditions shows the chip
 * alone; one with neither shows nothing.
 */
function Conditions({ kit }: Readonly<{ kit: PublicKit }>) {
  const { conditions, verdict } = kit;
  if (conditions === undefined && verdict === undefined) return;
  return (
    <div data-part="conditions" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        {conditions === undefined ? undefined : (
          <span className="font-display text-display uppercase">
            {/* Drawn for the eye, said in words (round 52 #158). */}
            <span aria-hidden="true">
              {conditions.feelsLike}{" "}
              <span className="text-dialed-text">{conditions.sky}</span>
            </span>
            <span className="sr-only normal-case">{conditions.said}</span>
          </span>
        )}
        <VerdictChip verdict={verdict} />
      </div>
      {conditions === undefined ? undefined : (
        <Mono step="xs" className="text-muted">
          {/* The dot drawn, a comma said. */}
          <Dotted parts={["Feels like", "Sky"]} />
        </Mono>
      )}
    </div>
  );
}

/**
 * A track per stat: distance and time always, pace and gain when known.
 */
function statTracks(count: number): string {
  if (count >= 4) return "grid-cols-4";
  if (count === 3) return "grid-cols-3";
  return "grid-cols-2";
}

function Stats({ kit }: Readonly<{ kit: PublicKit }>) {
  const stats: readonly StatWords[] = [
    kit.distance,
    {
      value: kit.time.value,
      unit: kit.time.isMoving ? "moving" : "time",
      said: { value: kit.time.said },
    },
    ...(kit.pace === undefined ? [] : [kit.pace]),
    ...(kit.gain === undefined
      ? []
      : [{ value: kit.gain.value, unit: `${kit.gain.unit} gain` }]),
  ];
  return (
    // As many tracks as there are stats, so three fill the row.
    <dl
      data-part="stats"
      className={`m-0 grid gap-2 border-y border-hairline py-3 ${statTracks(stats.length)}`}
    >
      {stats.map((stat) => (
        <div key={stat.unit} className="flex flex-col-reverse gap-0.5">
          {/* Flex boxes, so each line sets at its mono step's leading
              and the label sits tight under its number (R2-FEED-05). */}
          <dt className="flex">
            <Mono step="xs" className="text-muted">
              <Said shown={stat.unit} said={stat.said?.unit} />
            </Mono>
          </dt>
          <dd className="m-0 flex">
            <Mono step="md">
              <Said shown={stat.value} said={stat.said?.value} />
            </Mono>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A stat as drawn, and its halves as a screen reader should say them
 * where the drawn form misreads — the distance's unit, the time and the
 * pace.
 */
interface StatWords {
  readonly value: string;
  readonly unit: string;
  readonly said?: { readonly value?: string; readonly unit?: string };
}

function Said({
  shown,
  said,
}: Readonly<{ shown: string; said: string | undefined }>): JSX.Element {
  return said === undefined ? (
    <>{shown}</>
  ) : (
    <Spoken shown={shown} said={said} />
  );
}

/**
 * THE KIT · N: each piece by its closet name, a linked one opening its
 * product through the one outbound product link (which shows
 * the domain beside it), and what kind of piece it is. Absent with none.
 */
function Pieces({ pieces }: Readonly<{ pieces: readonly PublicPiece[] }>) {
  return (
    <PieceSection
      title="The kit"
      level={2}
      pieces={pieces}
      // The 600 is the name's own, so the type word keeps MONO.xs's weight.
      itemClassName="flex min-h-target items-center justify-between gap-3 border-b border-hairline py-2 text-body"
      row={(piece) => (
        <>
          {piece.link === undefined ? (
            <span className="min-w-0 font-semibold text-ink">{piece.name}</span>
          ) : (
            <span className="min-w-0 font-semibold">
              <ProductLink
                url={piece.link.url}
                garmentId={piece.link.garmentId}
                label={piece.name}
              />
            </span>
          )}
          <Mono step="xs" className="shrink-0 text-muted">
            <GarmentWords drawn={piece.kind} />
          </Mono>
        </>
      )}
    />
  );
}
