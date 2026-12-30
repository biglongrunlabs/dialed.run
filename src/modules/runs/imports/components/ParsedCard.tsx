import { Link, useNavigate } from "@tanstack/react-router";
import type { JSX, ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";

import type { Units } from "../../../../lib/contracts";
import { dayLabel, startAtTimeOfDay, timeOfDay } from "../../../../lib/dates";
import { measuredLine, paceForms } from "../../../../lib/contracts/measures";
import {
  precipWord,
  precipClassOf,
} from "../../../../lib/contracts/temperature";
import {
  ACTION_PRIMARY,
  ControlFailureBand,
  describedByFor,
  Dot,
  Dotted,
  dotted,
  Drawn,
  focusOnMount,
  FormFailureBand,
  FormField,
  GarminAttribution,
  INK_PILL,
  Mono,
  MONO_CLASS,
  PendingLabel,
  SECONDARY_PILL_INLINE,
  Spoken,
  SubmitButton,
  type ControlFailure,
  useFormSubmit,
  WeatherAttribution,
} from "../../../../ui";
import { runClockLabel } from "../../run-clock";
import { hasProvidersReading } from "../../run-conditions";
import type { RunSummary } from "../../service";
import {
  ConditionsRow,
  UNREAD,
  WaitingSlot,
  weatherShown,
} from "../../components/ConditionsBlock";

export type Retime = (input: {
  data: { runId: string; startedAt: number; shownStartedAt: number };
}) => Promise<"moved" | "no-weather" | "refused">;

/**
 * A1's one status region, as a card sees it: what it says now, so a card
 * can leave unheard the words the region is saying (#1123), and the way
 * to say a sentence of the card's own.
 */
export interface Region {
  told: string;
  say: (sentence: string) => void;
}

/**
 * The time correction's one field: a time input sends `HH:MM` or nothing.
 */
const retimeSchema = z.object({
  // zod's own clock time: the input sanitises what it holds, so a
  // hand-written pattern's edges could never be reached.
  time: z.iso.time({ precision: -1, error: "Pick the time the run started." }),
});

/**
 * A1's primary: the product flow's shared pink button, so it takes the same
 * width as every other one.
 */
const PRIMARY_ACTION = `target ${ACTION_PRIMARY}`;

/**
 * Moving on is what confirms the parse.
 */
const LOOKS_RIGHT = "What did you wear?";

/**
 * A1's way on from a run already logged: the ink pill, not the log verb's
 * pink, because opening a run is navigation.
 */
const OPEN_THAT_RUN = `${INK_PILL} no-underline`;

/**
 * Focuses an element that has just taken the place of the one that had focus
 * (the card for the well, or the well coming back), which left focus on the
 * page itself. Only when focus is lost: a runner who has moved on keeps their
 * place. At module scope, so as a ref callback React calls it once, on mount.
 */
export function focusIfLost(line: HTMLElement | null | undefined): void {
  // A removed element's focus falls to the body, in every browser.
  if (document.activeElement === document.body) line?.focus();
}

/**
 * What A1's one status region says when a file has become a run: the
 * strip's own words, so the strip knows when the region is saying it.
 */
export function parsedSentence(strip: string): string {
  return `Loaded ${strip}.`;
}

/**
The receipt's kicker, which the region says as a sentence.
*/
export const ALREADY_LOGGED = "Already logged";

/**
 * The card's header strip: the file, and Replace, whose description is the
 * strip's own line (D-187).
 *
 * The line is hidden from a screen reader only while the step's status region
 * is saying the same sentence, so it is heard once.
 *
 * Replace's description is a hidden copy of the said words: pointed at the
 * drawn line while `Drawn` hides it, a description would read the hidden dot
 * as well as the comma.
 */
function FileStrip({
  facts,
  onReplace,
  isHeard,
  takesFocus,
}: Readonly<{
  /**
  What the strip says of the file: "Parsed" and its name, or the name.
  */
  facts: readonly string[];
  onReplace: () => void;
  /**
  Whether the step's status region is saying this line right now.
  */
  isHeard: boolean;
  /**
  Whether focus lands here when the card takes the well's place.
  */
  takesFocus: boolean;
}>): JSX.Element {
  const lineId = useId();
  return (
    <div className="flex items-center justify-between gap-3 bg-notice inset-ring-1 inset-ring-notice-rule px-4 py-2">
      {/* `--quiet`: the strip is tinted, and `--label` on the light tint is
          4.3:1, under AA's 4.5:1. */}
      <span
        ref={takesFocus ? focusIfLost : undefined}
        tabIndex={takesFocus ? -1 : undefined}
        data-part="file-line"
        className="min-w-0 truncate"
      >
        <Drawn isHeard={isHeard}>
          <Mono step="xs" className="text-quiet">
            <Dotted parts={facts} />
          </Mono>
        </Drawn>
      </span>
      {/* Replace's description: read from a node it points at even while
          that node is hidden. */}
      <span id={lineId} hidden>
        {dotted(...facts).said}
      </span>
      <button
        type="button"
        aria-describedby={lineId}
        onClick={onReplace}
        className="target shrink-0 border-none bg-transparent font-semibold text-cold-text"
      >
        <Mono step="xs">Replace</Mono>
      </button>
    </div>
  );
}

/**
 * The start time on the stats line, as the button that opens the START TIME
 * row. Its name is exactly its visible words, "6:04 AM Change" or "6:07 AM
 * Changed" (WCAG 2.5.3, D-187), with nothing hidden added.
 */
function TimeButton({
  clock,
  isMoved,
  onPress,
}: Readonly<{
  clock: string;
  isMoved: boolean;
  onPress: () => void;
}>): JSX.Element {
  return (
    <button
      type="button"
      onClick={onPress}
      // A full 44 target with its box pulled back to the facts line, so the
      // row stays one mono line tall and the card is not bottom-heavy (D1-08).
      className="target -my-3.5 inline-flex items-center gap-2 border-none bg-transparent p-0 text-ink"
    >
      <Mono step="sm">{clock}</Mono>
      <span className="font-sans text-small font-semibold normal-case underline underline-offset-4">
        {isMoved ? "Changed" : "Change"}
      </span>
    </button>
  );
}

/**
 * The run in one line. On the parsed card focus lands here, because the
 * strip's words are the ones the status region is saying.
 */
function Headline({
  run,
  units,
  takesFocus,
}: Readonly<{
  run: RunSummary;
  units: Units;
  takesFocus: boolean;
}>): JSX.Element {
  const line = measuredLine(
    [
      [{ kind: "distance", distanceM: run.distanceM, spaced: true }],
      [{ kind: "duration", durationS: run.durationS }],
    ],
    units,
  );
  return (
    <p
      ref={takesFocus ? focusIfLost : undefined}
      tabIndex={takesFocus ? -1 : undefined}
      data-part="headline"
      className="m-0 font-display text-title uppercase"
    >
      <Spoken {...line} />
    </p>
  );
}

/**
The pace cell, said in words; nothing for a run with no distance.
*/
function paceCell(run: RunSummary, units: Units): ReactNode {
  const pace = paceForms(run.durationS, run.distanceM, units.distance);
  return pace === undefined ? undefined : <Spoken key="pace" {...pace} />;
}

/**
 * The mono facts line. Each bar stands in the gap left of its own cell and
 * the line clips what falls past its start, so a cell that wraps opens its
 * new line with no "|". The clip is horizontal only, and the line is pulled
 * back and padded by the same step, so the time's 44 target and its focus
 * ring are not cut.
 */
function Facts({ children }: Readonly<{ children: ReactNode[] }>): JSX.Element {
  return (
    <p
      className={`m-0 -ml-1 flex flex-wrap items-center gap-x-6 overflow-x-clip pl-1 ${MONO_CLASS.sm} text-label`}
    >
      {/* A cell with nothing in it — a run with no distance has no pace —
          is no cell, so no rule stands before the first one drawn. */}
      {children
        .filter((cell) => cell !== undefined)
        .map((cell, index) => (
          <span key={String(index)} className="relative flex items-center">
            {index === 0 ? undefined : (
              <span
                aria-hidden="true"
                data-part="fact-rule"
                className="absolute right-full mr-2 text-hairline-2"
              >
                |
              </span>
            )}
            {cell}
          </span>
        ))}
    </p>
  );
}

/**
 * The run's conditions before the correction, for the WAS line: drawn, and
 * said in words. Nothing when they could not be read: "no weather" would be
 * untrue of them.
 */
function conditionsWords(
  run: RunSummary,
  units: Units,
): { shown: string; said: string } | undefined {
  const { conditions } = run;
  if (run.isWeatherUnread) return undefined;
  if (conditions === undefined) {
    return { shown: "no weather", said: "no weather" };
  }
  return measuredLine(
    [
      [
        { kind: "temp", tempC: conditions.tempC, withLetter: true },
        {
          kind: "word",
          word: precipWord()[precipClassOf(conditions.precipMm)],
        },
      ],
      [{ kind: "temp", tempC: conditions.feelsLikeC, feels: "feels" }],
    ],
    units,
  );
}

/**
 * The conditions block while the weather for a corrected start is asked for.
 */
function WeatherFor({
  time,
  was,
  at,
  isProviders,
}: Readonly<{
  time: string;
  was: { shown: string; said: string } | undefined;
  at: string;
  /**
  Whether WAS is the provider's reading, which keeps its credit (D-144).
  */
  isProviders: boolean;
}>): JSX.Element {
  return (
    <div
      data-slot="conditions"
      data-state="fetching"
      data-ground="ink"
      className="flex flex-col gap-2 rounded-card bg-ground p-4 text-ink"
    >
      <Mono step="xs" className="text-muted">
        {`Weather for ${time}`}
      </Mono>
      <Mono step="sm">
        <PendingLabel label="" pendingLabel="Getting it" pending />
      </Mono>
      <Mono step="xs" className="text-quiet">
        Was{" "}
        {was === undefined ? undefined : (
          <>
            <Spoken {...was} />
            <Dot />
          </>
        )}
        {`at ${at}`}
      </Mono>
      {isProviders ? <WeatherAttribution /> : undefined}
    </div>
  );
}

/**
 * A1's START TIME row, inside the parsed card. Focus moves to the field when
 * it opens.
 */
function StartTimeRow({
  form,
  time,
  startsAt,
  onTime,
}: Readonly<{
  form: ReturnType<typeof useRetimeForm>;
  time: string;
  startsAt: string;
  onTime: (time: string) => void;
}>): JSX.Element {
  const hint = `The start time is ${startsAt}. Change it if your watch's clock was off.`;
  const error = form.fieldErrors.time;
  const field = form.field("time");
  return (
    <form
      method="post"
      ref={form.formRef}
      noValidate
      data-slot="start-time"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit({ time });
      }}
    >
      {/* `FormField` with its own input: `TextField` has no `time` type. */}
      <FormField name="time" label="Start time" hint={hint} error={error}>
        <input
          {...field}
          // Its hint or its message, whichever shows: `field`'s own
          // pointer is only ever that message's id, so it is not passed on.
          aria-describedby={describedByFor("time", { hint, error })}
          ref={focusOnMount}
          id="time"
          type="time"
          value={time}
          onChange={(event) => {
            onTime(event.target.value);
          }}
          className="w-full border-none bg-transparent"
        />
      </FormField>
      <FormFailureBand
        failure={form.failure}
        onRetry={form.retry}
        retryRef={form.retryRef}
      />
      <SubmitButton
        label="Get weather"
        pendingLabel="Getting"
        pending={form.pending}
      />
    </form>
  );
}

/**
 * The correction's form, with what a moved start and a start with no
 * weather each leave behind. Its own hook so the card can read `pending`
 * — the conditions block and the primary action both wait on it.
 */
function useRetimeForm({
  run,
  shownStartedAt,
  zone,
  retime,
  on,
}: Readonly<{
  run: RunSummary;
  /**
  The start the card shows, which the move is held to (#1832).
  */
  shownStartedAt: number;
  zone: string | undefined;
  retime: Retime;
  on: {
    moved: (startedAt: number) => void;
    noWeather: (time: string) => void;
    refused: () => void;
    /**
    The step's one status region (design 112: one per screen; #1123).
    */
    say: (sentence: string) => void;
  };
}>) {
  const form = useFormSubmit({
    carry: "run",
    schema: retimeSchema,
    action: async (values) => {
      const startedAt = startAtTimeOfDay(run.startedAt, zone, values.time);
      const outcome = await retime({
        data: { runId: run.id, startedAt, shownStartedAt },
      });
      // Refused is the server saying no to a run this card should not be
      // able to ask about (another day, or not this runner's), or to one
      // corrected elsewhere since the card was drawn. A failure like any
      // other: nothing changed. The run is read again, so the next press
      // holds the start it has now.
      if (outcome === "refused") {
        on.refused();
        throw new Error(outcome);
      }
      return { outcome, startedAt };
    },
    // The sentence depends on the answer, so `onSuccess` says it.
    successMessage: "",
    onSuccess: ({ outcome, startedAt }) => {
      const asked = runClockLabel(startedAt, zone);
      if (outcome === "moved") {
        form.announce(`Start time changed to ${asked}.`);
        on.moved(startedAt);
        return;
      }
      form.announce(
        `Still ${runClockLabel(run.startedAt, zone)}. Couldn't get weather for ${asked}. Try again?`,
      );
      on.noWeather(asked);
    },
  });
  // Said by the step's region, not a second one of the card's own: A1
  // mounts one region, outside everything it swaps (`UploadForm`'s `Told`).
  // Every change of the form's status goes there, an empty one too, or a
  // failure the form clears on the next input (R-179) would stay behind,
  // heard as current. A change, never the status it starts with: the card
  // can mount after the step has said "Parsed …" (in the browser it does),
  // and passing on its empty start would wipe that.
  const { status } = form;
  const { say } = on;
  const relayed = useRef(status);
  useEffect(() => {
    if (status === relayed.current) return;
    relayed.current = status;
    say(status);
  }, [status, say]);
  return form;
}

/**
 * A1 done: the parsed card and its conditions, in place (Product Screens
 * A1). *"The parsed card and conditions block appear together the moment
 * the file lands — one screen, no wizard step for weather."*
 *
 * **The start time is the one correction** (round 26, item 1). The time
 * on the stats line is a button, "6:04 AM Change"; it opens
 * the START TIME row in its place. While the weather for the new time is
 * fetched the conditions block says so, with what it was. On success the
 * row closes and the line reads "{t} · CHANGED"; on failure a band under
 * the block says `STILL {t0}`, and the server has put the time and the
 * conditions back. The date never changes. The primary action, pressed
 * mid-fetch, waits in brackets and then goes — never disabled.
 *
 * **One column at every width** (R55·233, with R54·168.1): the card,
 * the conditions block and the primary action in the phone's order, in
 * the page's 620. Round 25's desk rail for the block is
 * withdrawn; A2 and A3 keep theirs (R58·307).
 */
// fallow-ignore-next-line code-duplication -- a many-prop signature that matches feed/following/components/Feed.tsx FollowingTab only by destructuring one prop per line; one is a parsed run, the other the Following tab, and they share nothing to extract
export function ParsedCard({
  filename,
  run,
  units,
  retime,
  region,
  onRetimed,
  onReplace,
}: Readonly<{
  filename: string;
  run: RunSummary;
  units: Units;
  retime: Retime;
  region: Region;
  /**
  After the start moved, or a move was refused: the caller asks for the
  run again.
  */
  onRetimed: () => void;
  onReplace: () => void;
}>): JSX.Element {
  // The run's clock as the server worked it out, never the browser's own
  // zone read here, or this card and the runs list could disagree.
  const zone = run.clockZone;
  const [isRetiming, setIsRetiming] = useState(false);
  const [movedTo, setMovedTo] = useState<number | undefined>();
  // What the runner typed, if anything. Otherwise the field follows the
  // start as the card shows it: the run's own zone can arrive with its
  // weather, after the card has (#2273). What was typed on another zone's
  // clock goes when the zone does: it named a different moment.
  const [typed, setTyped] = useState<{ text: string; zone: typeof zone }>();
  const [noWeatherFor, setNoWeatherFor] = useState<string | undefined>();
  const shownStartedAt = movedTo ?? run.startedAt;
  // A run's zone can be missing, so "nothing typed" is asked first.
  const time =
    typed !== undefined && typed.zone === zone
      ? typed.text
      : timeOfDay(shownStartedAt, zone);
  const form = useRetimeForm({
    run,
    shownStartedAt,
    zone,
    retime,
    on: {
      moved: (startedAt) => {
        setMovedTo(startedAt);
        setTyped(undefined);
        setNoWeatherFor(undefined);
        setIsRetiming(false);
        onRetimed();
      },
      noWeather: setNoWeatherFor,
      refused: () => {
        setMovedTo(undefined);
        onRetimed();
      },
      say: region.say,
    },
  });
  const clock = runClockLabel(shownStartedAt, zone);

  return (
    <div className="flex flex-col gap-3">
      <div
        data-slot="parsed-card"
        data-state="parsed"
        className="overflow-hidden rounded-card border border-hairline bg-panel"
      >
        <FileStrip
          facts={["Loaded", filename]}
          onReplace={onReplace}
          isHeard={region.told.startsWith(parsedSentence(filename))}
          takesFocus={false}
        />
        <div className="flex flex-col gap-2 p-4">
          <Headline run={run} units={units} takesFocus />
          <GarminAttribution deviceName={run.deviceName} />
          <Facts>
            {[
              paceCell(run, units),
              dayLabel(run.startedAt, zone),
              ...(isRetiming
                ? []
                : [
                    <TimeButton
                      key="time"
                      clock={clock}
                      isMoved={movedTo !== undefined}
                      onPress={() => {
                        setIsRetiming(true);
                      }}
                    />,
                  ]),
            ]}
          </Facts>
          {isRetiming ? (
            <StartTimeRow
              form={form}
              time={time}
              startsAt={clock}
              onTime={(text) => {
                setTyped({ text, zone });
              }}
            />
          ) : undefined}
        </div>
      </div>
      <RunConditions
        run={run}
        units={units}
        zone={zone}
        time={time}
        pending={form.pending}
        isRetiming={isRetiming}
      />
      {/* The band says what is still true, under the block. Its box is
          always here, so the block and the action stay two gaps apart
          whether or not it holds a band. */}
      <div className="flex flex-col">
        <ControlFailureBand
          failure={noWeatherFailure(noWeatherFor, run.startedAt, zone)}
          onRetry={() => {
            void form.submit({ time });
          }}
        />
      </div>
      <LooksRightAction runId={run.id} pending={form.pending} />
    </div>
  );
}

/**
 * While the weather is fetched the primary action is a button that holds the
 * runner's press, and goes once the fetch settles, whichever way it went: the
 * run is right either way, with the new time or the old.
 */
function LooksRightAction({
  runId,
  pending,
}: Readonly<{ runId: string; pending: boolean }>): JSX.Element {
  const navigate = useNavigate();
  const [isWaitingToGo, setIsWaitingToGo] = useState(false);
  useEffect(() => {
    if (isWaitingToGo && !pending) {
      void navigate({ to: "/feed/attach/$runId", params: { runId } });
    }
  }, [isWaitingToGo, pending, navigate, runId]);
  return pending ? (
    <button
      type="button"
      data-slot="primary-action"
      onClick={() => {
        setIsWaitingToGo(true);
      }}
      className={PRIMARY_ACTION}
    >
      <PendingLabel
        label={LOOKS_RIGHT}
        pendingLabel={LOOKS_RIGHT}
        pending={isWaitingToGo}
      />
    </button>
  ) : (
    <Link
      to="/feed/attach/$runId"
      params={{ runId }}
      data-slot="primary-action"
      className={`no-underline ${PRIMARY_ACTION}`}
    >
      {LOOKS_RIGHT}
    </Link>
  );
}

interface RunConditionsProps {
  run: RunSummary;
  units: Units;
  zone: string | undefined;
  time: string;
  pending: boolean;
  /**
  Whether the start-time row is open, where Change is not.
  */
  isRetiming: boolean;
}

function RunConditions(props: Readonly<RunConditionsProps>): JSX.Element {
  const { run, units, zone } = props;
  if (props.pending) {
    return (
      <WeatherFor
        time={runClockLabel(
          startAtTimeOfDay(run.startedAt, zone, props.time),
          zone,
        )}
        was={conditionsWords(run, units)}
        at={runClockLabel(run.startedAt, zone)}
        isProviders={hasProvidersReading(run)}
      />
    );
  }
  // While the start-time row is open there is no Change to name, so the note
  // speaks to the row.
  const note = (
    <p className="m-0 text-small text-quiet">
      {props.isRetiming ? RETIMING_NOTE : RESTING_NOTE}
    </p>
  );
  // The card asks again by itself, so the slot keeps the block's room.
  if (weatherShown(run) === "unread") {
    return (
      <WaitingSlot
        state="unread"
        kicker={UNREAD}
        line={UNREAD_LINE}
        note={note}
      />
    );
  }
  return <ConditionsRow run={run} units={units} note={note} />;
}

/**
 * Under "Conditions didn't load" (the owner, 2026-12-30). Not a run page's
 * "Reload the page": that would lose this card, which asks again by itself.
 */
const UNREAD_LINE = "Your run is saved. You can go on without them.";

const RESTING_NOTE =
  "Never typed by hand. Wrong time? Press Change beside the start time and we’ll get the weather for it.";

const RETIMING_NOTE =
  "Never typed by hand. Set the start and we’ll get the weather for it.";

/**
 * The band under the block when the new start had no weather: the time
 * still true, and what could not be fetched. None while nothing failed.
 */
function noWeatherFailure(
  noWeatherFor: string | undefined,
  startedAt: number,
  zone: string | undefined,
): ControlFailure | undefined {
  return noWeatherFor === undefined
    ? undefined
    : {
        kicker: `Still ${runClockLabel(startedAt, zone)}`,
        message: `Couldn't get weather for ${noWeatherFor}. Try again?`,
      };
}

/**
 * A1 duplicate: a receipt, not a failure, drawn from the run already logged
 * and its own conditions. It opens the run where it is: A2 if it has no kit,
 * the run otherwise.
 */
export function DuplicateCard({
  filename,
  run,
  units,
  onReplace,
}: Readonly<{
  filename: string;
  run: RunSummary;
  units: Units;
  onReplace: () => void;
}>): JSX.Element {
  const { conditions, entryId } = run;
  const zone = run.clockZone;
  const facts: ReactNode[] = [
    dayLabel(run.startedAt, zone),
    runClockLabel(run.startedAt, zone),
  ];
  if (conditions !== undefined) {
    facts.push(
      <span key="conditions" className="text-dialed-text">
        <Spoken
          {...measuredLine(
            [
              [
                { kind: "temp", tempC: conditions.tempC, withLetter: true },
                {
                  kind: "word",
                  word: precipWord()[precipClassOf(conditions.precipMm)],
                },
              ],
            ],
            units,
          )}
        />
      </span>,
    );
  }

  return (
    <>
      <div
        data-slot="parsed-card"
        data-state="duplicate"
        className="overflow-hidden rounded-card border border-hairline bg-panel"
      >
        <FileStrip
          facts={[filename]}
          onReplace={onReplace}
          isHeard={false}
          takesFocus
        />
        <div className="flex flex-col gap-2 p-4">
          {/* Heard from the status region instead, which says this the
              whole time a receipt is up. */}
          <Drawn isHeard>
            <Mono step="xs" className="text-muted">
              {ALREADY_LOGGED}
            </Mono>
          </Drawn>
          <Headline run={run} units={units} takesFocus={false} />
          <Facts>{facts}</Facts>
          {hasProvidersReading(run) ? <WeatherAttribution /> : undefined}
          <p className="m-0 text-body">
            This run is already in your log. Nothing new was added.
          </p>
          {/* Does what the strip's Replace does: back to the drop zone. */}
          <p
            data-part="wrong-file"
            className="m-0 flex flex-wrap items-center gap-3 text-body"
          >
            <span>Wrong file?</span>
            <button
              type="button"
              onClick={onReplace}
              className={`target ${SECONDARY_PILL_INLINE}`}
            >
              Choose another file
            </button>
          </p>
        </div>
      </div>
      {entryId === undefined ? (
        <Link
          to="/feed/attach/$runId"
          params={{ runId: run.id }}
          data-slot="primary-action"
          className={`target ${OPEN_THAT_RUN}`}
        >
          Open that run
        </Link>
      ) : (
        <Link
          to="/runs/$runId"
          params={{ runId: run.id }}
          data-slot="primary-action"
          className={`target ${OPEN_THAT_RUN}`}
        >
          Open that run
        </Link>
      )}
    </>
  );
}
