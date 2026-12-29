import { Link } from "@tanstack/react-router";
import type { JSX, ReactNode } from "react";

import { Mono, Spoken, WeatherAttribution } from "../../../../ui";
import {
  type B2Header,
  type B2View,
  type CallReading,
  type Line,
  words,
} from "../../evidence";
import { tagWords } from "../words";
import { CallCount } from "./CallCount";
import { DrawnLine, WhenLine } from "./DrawnLine";
import { KitParagraph, KitPieces } from "./KitPieces";
import { ScreenHeadline } from "./ScreenHeadline";
import { WhyNots } from "./WhyNots";

/**
 * What `CallTab` puts into the screen, since the Call's view model cannot.
 */
export interface CallScreenSlots {
  /**
   * The hour line: "TOMORROW · 6:15 AM · STEADY". See `WhenLine`.
   */
  when: ReactNode;
  /**
   * B2's "RUNNERS IN THESE CONDITIONS" block (`CallConditions`). When it draws
   * nothing, as under five runners, nothing takes its place.
   */
  sameConditions: ReactNode;
}

interface CallScreenProps {
  view: B2View;
  /**
  Below the threshold the screen draws the count alone, and fills no slot.
  */
  slots?: CallScreenSlots | undefined;
  hasVerdicts?: boolean | undefined;
  /**
  Whether the runner has a place to ask a forecast for, on a Call.
  */
  hasPlace?: boolean | undefined;
  reading?: CallReading | undefined;
}

type CallHeader = Extract<B2Header, { kind: "call" }>;

/**
 * Screen B2, the Call's answer, in its four states, over the view model
 * (`b2View`), which carries every fact its boards draw but one: whether
 * the runner has a place (`hasPlace`).
 *
 * - **the Call**, confident or probable (Round 62, "B2 probable"): the
 *   hour line, the verb, the confidence chip, the kit, the hi-viz
 *   paragraph, the feed's block, the why-nots;
 * - **a borrowed Call at home** (C1b, 363.3 and Round 63, 371): BORROWED
 *   CALL in the heading over the verb, the field's sentence under it, and
 *   no chip;
 * - **no forecast** (C0a, 371): NO FORECAST in the heading over the verb,
 *   and under it the sentence and the chip with no "IN BAND";
 * - **below the threshold** (C0b): the count alone.
 *
 * It formats nothing and decides no wording: every string is the view's
 * or the evidence table's (`words`). Each part is absent when the
 * view has nothing for it; none is hidden by state. So C1b and C0a carry
 * no paragraph because the engine has no sentence there, and why-nots show
 * wherever the view offers one.
 *
 * A Call with a forecast reads its hour under the heading (R65·378):
 * `reading` is `callReading` over the request's conditions, which the
 * result does not carry, so the route passes it.
 *
 * Pure: no server function, loader, clock or binding; `/call` mounts it
 * (design 361). The feed's block sits between the paragraph and the why-nots, as
 * the Call Epic's B2 orders them (the owner's call: design 302, Q9).
 */
export function CallScreen({
  view,
  slots,
  hasVerdicts,
  hasPlace,
  reading,
}: Readonly<CallScreenProps>): JSX.Element {
  const { header } = view;
  if (header.kind === "count") {
    return <CallCount header={header} hasVerdicts={hasVerdicts} />;
  }
  return (
    <div data-part="call" className="flex flex-col gap-6">
      <CallTop
        header={header}
        hasPlace={hasPlace}
        when={slots?.when}
        reading={reading}
      />
      <KitPieces pieces={view.pieces} />
      <KitParagraph text={view.paragraph} />
      {slots?.sameConditions}
      <WhyNots rows={view.whyNot} />
    </div>
  );
}

/**
 * What a Call's heading says before its verb. It is a tag inside the screen's
 * one `h1`, so a runner moving by heading hears it. A Call with neither
 * qualifier has no tag.
 */
interface Qualifier {
  text: string;
  isBorrowed: boolean;
}

/**
 * The heading, then what stands under it, by state. The hour line is
 * over the `h1` in every state: it says when, not what the Call is.
 *
 * - **No forecast** (C0a): NO FORECAST in the heading, and under it the
 *   sentence with the chip over all the runner's runs.
 * - **A header with a body** (C1b's borrowed Call): its title in the
 *   heading and its body in the field under it, so no chip repeats the
 *   title.
 * - **Otherwise**: the confidence chip under the verb.
 *
 * With a forecast, the hour's reading closes the heading's block (R65·378).
 * With none there is no reading to draw.
 */
function CallTop({
  header,
  hasPlace,
  when,
  reading,
}: Readonly<{
  header: CallHeader;
  /**
  `CallScreen`'s: with none, the no-forecast note says why.
  */
  hasPlace: boolean | undefined;
  when: ReactNode;
  reading: CallReading | undefined;
}>): JSX.Element {
  if (header.noForecast !== undefined) {
    return (
      <CallHeading
        verb={header.verb}
        qualifier={{ text: words.noForecast.text, isBorrowed: false }}
        when={when}
      >
        <NoForecastNote
          chip={header.noForecast}
          isPlaceless={hasPlace === false}
        />
      </CallHeading>
    );
  }
  if (header.body !== undefined) {
    return (
      <CallHeading
        verb={header.verb}
        qualifier={{ text: header.title.shown, isBorrowed: true }}
        when={when}
      >
        <BorrowedField body={header.body} />
        <HourReading reading={reading} />
      </CallHeading>
    );
  }
  return (
    <CallHeading verb={header.verb} when={when}>
      <ConfidenceChip line={header.title} />
      <HourReading reading={reading} />
    </CallHeading>
  );
}

/**
 * The verb the kit is introduced with, as the screen's one `h1`, with its
 * qualifier's tag inside it.
 *
 * The words are typed in their own case and drawn in capitals, so the heading
 * is heard as words: "Borrowed call, Probably wear". The tag's said form
 * carries the comma, which voices the line break.
 */
function CallHeading({
  verb,
  qualifier,
  when,
  children,
}: Readonly<{
  verb: string;
  qualifier?: Qualifier | undefined;
  when: ReactNode;
  children: ReactNode;
}>): JSX.Element {
  return (
    <div data-part="heading" className="flex flex-col gap-2">
      <WhenLine when={when} />
      <ScreenHeadline className="m-0 flex flex-col gap-2 font-display text-display uppercase">
        <QualifierTag qualifier={qualifier} />
        <span>{verb}</span>
      </ScreenHeadline>
      {children}
    </div>
  );
}

function QualifierWords({ text }: Readonly<{ text: string }>): JSX.Element {
  return (
    <Mono step="xs">
      <Spoken {...tagWords(text)} />
    </Mono>
  );
}

function QualifierTag({
  qualifier,
}: Readonly<{ qualifier: Qualifier | undefined }>): JSX.Element | undefined {
  if (qualifier === undefined) return undefined;
  return qualifier.isBorrowed ? (
    <span
      data-ground="ink"
      className="self-start bg-ground px-2 py-1 text-hiviz-text"
    >
      <QualifierWords text={qualifier.text} />
    </span>
  ) : (
    <span className="self-start border border-ink px-2 py-1">
      <QualifierWords text={qualifier.text} />
    </span>
  );
}

/**
 * The chip is drawn the same for PROBABLE as for CONFIDENT (363.1).
 */
function ConfidenceChip({ line }: Readonly<{ line: Line }>): JSX.Element {
  return (
    <Mono step="xs" className="self-start border border-ink px-2 py-1">
      <DrawnLine line={line} />
    </Mono>
  );
}

/**
 * C1b's field under the heading: the one block that is hi-viz on ink, because
 * it is the app saying whose runs the Call leans on. Its title is the heading's
 * tag, so it carries the body's sentence alone.
 */
function BorrowedField({ body }: Readonly<{ body: Line }>): JSX.Element {
  return (
    <p
      data-ground="ink"
      data-part="borrowed"
      className="m-0 bg-ground p-4 text-body text-hiviz-text"
    >
      <Spoken shown={body.shown} said={body.said} />
    </p>
  );
}

/**
 * C0a with no forecast (Round 63, 371, superseding Round 62's card): the
 * sentence saying so under the heading, then the chip over all the
 * runner's runs, PROBABLE · [N RUNS]. It holds no forecast and no
 * reading, so it carries no weather credit.
 *
 * With no place to ask a forecast for, there is none until one is added:
 * the sentence says so (the owner's wording, 2026-12-24), and "Add where
 * you run" goes under it, to How you run, as a run with no place offers
 * it (Round 62 · 354).
 */
function NoForecastNote({
  chip,
  isPlaceless,
}: Readonly<{ chip: Line; isPlaceless: boolean }>): JSX.Element {
  return (
    <div data-part="no-forecast" className="flex flex-col gap-2">
      <p className="m-0 text-body text-quiet">
        {isPlaceless ? words.noPlaceBody.text : words.noForecastBody.text}
      </p>
      {isPlaceless ? <AddPlace /> : undefined}
      <ConfidenceChip line={chip} />
    </div>
  );
}

/**
 * "Add where you run", to How you run, where a place is added: the text
 * link a run with no place offers (Round 62 · 354), in its look.
 */
function AddPlace(): JSX.Element {
  return (
    <Link
      to="/onboarding/settings/$section"
      params={{ section: "calibration" }}
      className="target flex items-center self-start text-small font-semibold text-ink underline underline-offset-4"
    >
      Add where you run
    </Link>
  );
}

/**
 * The hour's reading: feels-like leads, then the air temperature. The numbers
 * are Visual Crossing's forecast, so the row ends with its credit (D-144).
 */
function HourReading({
  reading,
}: Readonly<{ reading: CallReading | undefined }>): JSX.Element | undefined {
  if (reading === undefined) return undefined;
  return (
    <p
      data-part="reading"
      className="m-0 flex flex-wrap items-baseline gap-x-2"
    >
      <span className="text-lead font-bold">
        <Spoken {...reading.feels} />
      </span>
      <Mono step="xs" className="text-quiet">
        <Spoken {...reading.air} />
      </Mono>
      <WeatherAttribution isCompact />
    </p>
  );
}
