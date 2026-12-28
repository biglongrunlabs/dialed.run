import { Link } from "@tanstack/react-router";
import type { JSX, ReactNode, Ref } from "react";

import { dotted, Mono, shortId, Spoken } from "../../../../ui";
import type { OtherPhoto, OtherPhotos as Others } from "../other-photos";
import { useKitOriginSearch } from "./kit-origin";
import { reviewPhotoSrc } from "./review-photo-src";

/**
 * The same runner's other photos, on a Review row about an intimate image
 * (D-117): the reasonable effort on copies the TAKE IT DOWN Act asks for,
 * made by a person looking. `PhotoMatches` beside it is the fingerprint
 * search across every runner (D-142).
 *
 * Each photo is served from `/desk/review-photo/`, because a copy may be
 * hidden too, and carries its id, which the takedown form under Review
 * takes: cut short on screen, whole in the tooltip and when said.
 *
 * Nothing renders for a row that lists none (`undefined`). An empty list
 * says so in words, because "this runner has posted nothing else" is an
 * answer the operator needs. The kicker counts them all, not only those
 * shown.
 */
export function OtherPhotos({
  others,
}: Readonly<{
  others: Others | undefined;
}>): JSX.Element | undefined {
  if (others === undefined) return undefined;
  const { photos, total } = others;
  return (
    <PhotoSection
      part="other-photos"
      level={3}
      title={
        total === 0
          ? "Their other photos"
          : dotted("Their other photos", String(total))
      }
    >
      {photos.length === 0 ? (
        <span className="text-micro text-quiet">
          No other photos from this runner.
        </span>
      ) : (
        <ul
          role="list"
          className="m-0 grid list-none grid-cols-3 gap-x-3 gap-y-2 p-0 desk:grid-cols-[repeat(6,--spacing(24))]"
        >
          {photos.map((photo) => (
            <li key={photo.id} className="flex min-w-0 flex-col gap-1">
              <Thumbnail photo={photo} />
              <span title={photo.id} className="text-muted">
                <span aria-hidden="true">
                  <Mono step="xs">{shortId(photo.id)}</Mono>
                </span>
                <span className="sr-only">{photo.id}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <MorePhotos more={total - photos.length} handle={others.handle} />
    </PhotoSection>
  );
}

/**
 * The frame Review's photo lists share: a mono heading, then the list or the
 * sentence standing in for it. `titleRef` makes the heading a place a script
 * can put focus; it is not a control, so never a tab stop.
 */
export function PhotoSection({
  part,
  title,
  level,
  titleRef,
  children,
}: Readonly<{
  part: string;
  title: string | Readonly<{ shown: string; said: string }>;
  /**
   * The heading's place under Review's h1: 2 beside the page's own lists, 3
   * inside a row of one. A screen reader moves by heading.
   */
  level: 2 | 3;
  titleRef?: Ref<HTMLHeadingElement> | undefined;
  children: ReactNode;
}>): JSX.Element {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div data-part={part} className="flex flex-col gap-2">
      <Heading
        ref={titleRef}
        tabIndex={titleRef === undefined ? undefined : -1}
        className="text-label uppercase"
      >
        <Mono step="xs">
          {typeof title === "string" ? title : <Spoken {...title} />}
        </Mono>
      </Heading>
      {children}
    </div>
  );
}

/**
 * What the 12 leave out: a count, and D8 filtered to the runner, where
 * the rest of them can be looked at. A runner with no handle cannot be
 * searched for, so the count stands alone.
 */
function MorePhotos({
  more,
  handle,
}: Readonly<{ more: number; handle: string | undefined }>):
  JSX.Element | undefined {
  if (more <= 0) return undefined;
  const count = `+ ${String(more)} more`;
  return (
    <span data-part="more-photos" className="self-start uppercase">
      {handle === undefined ? (
        <Mono step="sm">{count}</Mono>
      ) : (
        <Link
          to="/desk/runners"
          search={{ query: handle, filter: "all" }}
          className="target -my-3.5 flex items-center text-ink"
        >
          {/* The "+" and the dot drawn, not said (#1634 A37's "+",
              #1639 A9's dot): "3 more, Open @x in Runners". */}
          <Mono step="sm">
            <Spoken
              shown={`${count} · Open @${handle} in Runners`}
              said={`${String(more)} more, Open @${handle} in Runners`}
            />
          </Mono>
        </Link>
      )}
    </span>
  );
}

/**
 * One photo, a link to the Desk's view of its kit (#388), which opens
 * whatever the kit's audience or state. The alt names the photo by its
 * id, so a list of them is not the same name read over and over.
 */
function Thumbnail({ photo }: Readonly<{ photo: OtherPhoto }>): JSX.Element {
  return (
    <Link
      to="/desk/kit/$entryId"
      params={{ entryId: photo.entryId }}
      search={useKitOriginSearch()}
      className="target block"
    >
      <img
        src={reviewPhotoSrc(photo.photoKey)}
        alt={`${photo.id}: open its kit`}
        className="aspect-square w-full rounded-tight border border-hairline object-cover"
      />
    </Link>
  );
}
