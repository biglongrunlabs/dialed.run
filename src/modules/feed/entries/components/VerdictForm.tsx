import type { ComponentProps, JSX, ReactNode } from "react";
import { useState } from "react";

import {
  entryTags,
  verdictScale,
  writableAudienceOf,
} from "../../../../lib/contracts";
import type {
  Units,
  VerdictValue,
  WritableAudience,
} from "../../../../lib/contracts";
import { dayLabel, runZoneOf, viewerClockLabel } from "../../../../lib/dates";
import { runsLabel } from "../../../../lib/runs-label";
import type { BandRun } from "../band-runs";
import { BackToRun } from "../../attach/components/BackToRun";
import { BandRunsCard } from "./BandRunsCard";
import { ThisRunCard } from "../../attach/components/ThisRunCard";
import {
  bandForms,
  distanceNumber,
  measuredLine,
} from "../../../../lib/contracts/measures";
import {
  AUDIENCE_HINTS,
  AUDIENCE_LABELS,
  ChoiceList,
  DeskSplit,
  FieldMessage,
  FlowStep,
  FormErrorSummary,
  FormFailureBand,
  FormStatus,
  GarminAttribution,
  LOG_FLOW,
  Mono,
  MONO_CLASS,
  PhoneBell,
  PICKED_AUDIENCES,
  PUBLIC_PREVIEW_LINE,
  RailCard,
  Spoken,
  SubmitButton,
  useFormSubmit,
  useUnconfirmedRefusal,
  verdictHue,
  WeatherAttribution,
} from "../../../../ui";
import type { FieldProps } from "../../../../ui";

/**
 * `relative` and `px-3`, because the brackets are pinned to the cell's edges
 * and sit in that gutter, outside the text flow. The gutter is on every cell:
 * adding it only to the chosen one would re-flow its label the instant it was
 * picked.
 *
 * `justify-center`, so a one-word label sits between the two lines of its
 * neighbours, as the board draws it; the conformance spec compares each cell's
 * alignment with the board's.
 */
const VERDICT_BASE =
  "relative flex flex-col items-center justify-center gap-0 rounded-card px-3 py-3 text-center text-micro font-semibold uppercase";

/**
 * A bracket, pinned to one edge of the cell and vertically centred. Out of the
 * flow, so the cell's `flex-col` cannot stack it as a row and a label wrapping
 * to two lines cannot split the pair.
 */
const BRACKET_BASE = "pointer-events-none absolute inset-y-0 flex items-center";

/**
 * The chosen cell: its verdict's hue, not a colour for "chosen". `verdictHue`
 * is the table `VerdictChip` reads too.
 *
 * `border` on both states, so choosing a cell adds no one-pixel shift.
 * `verdict-lock` lands the fill on the brackets' duration and curve, and only
 * on the chosen cell, so an un-chosen one reverts at once.
 */
function verdictChosen(value: VerdictValue): string {
  return `verdict-lock ${VERDICT_BASE} border ${verdictHue(value)}`;
}

const VERDICT_RESTING = `${VERDICT_BASE} border border-hairline`;

/**
 * The cell's focus ring. The radio inside it holds focus, so the ring is
 * drawn on the cell (`has-[:focus-visible]`), as the tap list's chips do.
 */
const VERDICT_FOCUS =
  "cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink";

/**
 * The native radio, filling its cell rather than `sr-only`: a pointer
 * aimed at the cell lands on the control, not on the label's words (the
 * tap list's chips found this; see `TapListForm`).
 */
const VERDICT_RADIO =
  "absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none opacity-0";
import { submitVerdictInput } from "../../inputs";
import { BandHistory, withThisRun } from "./BandHistory";
import { isProvidersReading } from "../../conditions/strip";
import {
  NotedReceipt,
  notedAnnouncement,
  type NotedSentence,
} from "./NotedReceipt";
import { SpecificsSheet } from "./SpecificsSheet";
import { SpecificsPage } from "./SpecificsPage";
import { PushFrame } from "../../attach/components/PushPage";
import { isAtDesk } from "../../kit-push";
import { VerdictChips } from "./VerdictChips";
import type { BandSignals } from "../band-signals";
import { EffortField, useEffortPick } from "./EffortField";
import { suggestChips } from "../chips";
import { notedBandFloor, notedPlan } from "../../noted";
import type { Chip, EntryTag, Flag, ItemFlagChoice } from "../chips";
import type { entryDetailForViewer } from "../entries";
import { isOneOf } from "../../../../lib/narrow";
import { toggledIn } from "../../../../lib/toggled-in";

type Entry = NonNullable<Awaited<ReturnType<typeof entryDetailForViewer>>>;

/**
 * Ties the audience group to the sentence beneath it. A constant will do: one
 * verdict form per page.
 */
const SHARE_HINT_ID = "verdict-share-hint";

const LABELS = {
  verdict: "Did it work?",
  tags: "Tags",
  itemFlags: "Per-item notes",
  audience: "Who sees this run",
};

/**
 * The header's question, which is also the verdict row's name: the row's
 * `fieldset` is labelled by it rather than carrying a legend of its own,
 * because the board draws the question once, in the header.
 */
const QUESTION_ID = "verdict-question";

/**
 * A3's header: the run, where and when it happened, and the question.
 *
 * `data-ground="ink-until-wide"` inverts the tokens inside it on the phone
 * only; from `wide` it sits on the page's own ground.
 *
 * The phone reads run, then question; the desk reads question, then run.
 * Reordering one set with `order-*` would show one sequence and announce the
 * other (WCAG 1.3.2), so the run's line is written twice and `display: none`
 * keeps the hidden one out of the reading order.
 */
function RunHeader({
  entry,
  units,
  clockZone,
}: Readonly<{
  entry: Entry;
  units: Units;
  clockZone: string | undefined;
}>): JSX.Element {
  const { when, headline } = headerLines(entry, units, clockZone);
  return (
    <header
      data-slot="header"
      data-ground="ink-until-wide"
      className="-mx-5 -mt-6 flex flex-col gap-2 bg-ground px-5 py-5 text-ink wide:mx-0 wide:mt-0 wide:gap-1 wide:px-0 wide:py-0"
    >
      {/* "← Back" above the title at both widths, sharing its row with
          the phone's bell (Round 55 · 242; Design 169.1). */}
      <div className="flex items-center justify-between gap-3">
        <BackToRun runId={entry.runId} />
        <PhoneBell />
      </div>
      <span
        data-part="when"
        className={`${MONO_CLASS.xs} text-muted wide:hidden`}
      >
        <Spoken {...when} />
      </span>
      <p
        data-part="headline"
        className="m-0 font-display text-display uppercase wide:hidden"
      >
        <Spoken {...headline} />
      </p>
      <h1
        id={QUESTION_ID}
        className="m-0 text-body font-normal text-quiet wide:font-display wide:text-title wide:text-ink"
      >
        {LABELS.verdict}
      </h1>
      {/* The run came through Garmin's API: its credit is the first line
          under the title (G1; D2-12), once on the screen. */}
      <GarminAttribution deviceName={entry.deviceName} />
      <span
        data-part="desk-line"
        className={`${MONO_CLASS.xs} hidden text-dialed-text wide:block`}
      >
        <Spoken
          shown={`${when.shown} · ${headline.shown}`}
          said={`${when.said}, ${headline.said}`}
        />
      </span>
      {/* The headline is the provider's reading at every width, and this is the
          screen's one credit for it: the rail draws none (D-144). */}
      {isProvidersReading(entry.conditions) ? (
        <WeatherAttribution />
      ) : undefined}
    </header>
  );
}

/**
 * The header's two lines, each drawn and said: when the run started, on the
 * run's clock (`clockOf`), and how far, at what.
 *
 * With conditions the board drops the unit to fit the temperature (`6.2 AT
 * 41°`); a reader still needs it, and in words: "6.2 miles at 41 degrees".
 */
function headerLines(
  entry: Entry,
  units: Units,
  clockZone: string | undefined,
): {
  when: { shown: string; said: string };
  headline: { shown: string; said: string };
} {
  const day = dayLabel(entry.startedAt, clockZone);
  const time = viewerClockLabel(entry.startedAt, { homeZone: clockZone });
  const when = { shown: `${day} · ${time}`, said: `${day}, ${time}` };
  const far = measuredLine(
    [[{ kind: "distance", distanceM: entry.distanceM, spaced: true }]],
    units,
  );
  if (entry.conditions === undefined) return { when, headline: far };
  const at = measuredLine(
    [[{ kind: "temp", tempC: entry.conditions.tempC }]],
    units,
  );
  return {
    when,
    headline: {
      shown: `${distanceNumber(entry.distanceM, units.distance)} at ${at.shown}`,
      said: `${far.said} at ${at.said.charAt(0).toLowerCase()}${at.said.slice(1)}`,
    },
  };
}

/**
 * The clock a run is read on: its conditions' zone, else the runner's own,
 * as `RunSummary.clockZone` is for the runs list, so A3 never dates a run
 * a day off from the list (P2a-02).
 */
function clockOf(
  entry: Entry,
  homeZone: string | undefined,
): string | undefined {
  return runZoneOf(entry.conditions?.timeZone, homeZone);
}

/**
 * The verdict (screen A3) — the one screen the whole product turns on.
 *
 * A verdict is per-run, stored as -2..+2 with 0 meaning dialed, and the
 * per-item signal is a `flag`, not a second verdict (docs/contracts.md).
 *
 * **A3 never navigates** (round 21, ask 3; product.md §5). Logging lands
 * Noted in the submit's place and the tab bar is the exit, on every run —
 * including the two with nothing to count, which used to be sent to their
 * entry instead. And **the photo is not here any more**: round 20 moved
 * the outfit photo to A2, where the kit is chosen.
 */
export function VerdictForm({
  entry,
  bandFloor,
  submitVerdict,
  itemBandWearStat,
  units,
  history,
  privateLine,
  isVerified,
  homeZone,
  ...step
}: Readonly<{
  entry: Entry;
  /**
   * The runner's own zone, the clock for a run whose conditions carry none, as
   * in the runs list.
   */
  homeZone: string | undefined;
  bandFloor: number | undefined;
  units: Units;
  /**
   * This runner's history in the run's band, all read over the same in-band
   * entries: `counts`, verdicts keyed −2..+2, for the line beneath the row
   * (R-97); `signals`, each kit garment's record and the tag use, for the chips
   * and the rail's kit record; `runs`, the rail's band history.
   *
   * Absent when the run has no conditions, and so no band: then there is no
   * line, the chips suggest no garment, and the rail shows the run and the kit
   * without records.
   */
  history:
    | {
        counts: Readonly<Record<number, number>>;
        signals: BandSignals;
        runs: readonly BandRun[];
      }
    | undefined;
  submitVerdict: (input: { data: Record<string, unknown> }) => Promise<unknown>;
  itemBandWearStat: (input: {
    data: { itemId: string; bandFloorC: number };
  }) => Promise<{ worn: number; total: number }>;
  /**
   * The line under the audience group for PRIVATE, given the id the radio is
   * described by. The route passes in onboarding's `PrivateRunLine`.
   */
  privateLine: (hintId: string) => ReactNode;
  /**
   * Whether the runner's address is confirmed. If not, the audience is held at
   * PRIVATE (D-50).
   */
  isVerified: boolean;
  /**
   * A3b at the desk: whether it is pushed, read from A3's URL, and the two
   * moves, which the route makes because it owns the URL.
   */
  push: { isPushed: boolean; onPush: () => void; onDone: () => void };
}>) {
  const given = useAnswer(entry);
  const { verdict, setVerdict, tags, setTags, flags, setFlags } = given;
  const [audience, setAudience] = useHeldAudience(entry.audience, isVerified);
  // Present once the verdict is saved. The sentence inside it can still be
  // absent: the save landed and only the record's count failed to come
  // back, and the receipt is not held hostage to it.
  const [noted, setNoted] = useState<{
    sentence: NotedSentence | undefined;
  }>();
  const effort = useEffortPick(entry.effort);

  // Equivalent mutant on the fallback: every item is seeded above, so the
  // lookup always finds one. The `??` is `noUncheckedIndexedAccess`'s, not
  // the runtime's — and it is hoisted out of the JSX because a `Stryker
  // disable` comment does not attach inside an expression container.
  // Stryker disable next-line StringLiteral
  const flagFor = (itemId: string) => flags[itemId] ?? "none";

  /**
   * Noted's sentence: what the verdict just did to a record, or — when
   * there was nothing to count — which input was missing (`notedPlan`).
   *
   * **Nothing here may fail the save.** This runs after the verdict has
   * landed, and a throw from it used to reach `useFormSubmit` as the
   * submission's own failure: "Nothing saved", the form unlocked, and a
   * runner invited to log a verdict that was already logged. A count that
   * does not come back leaves the receipt without its sentence instead.
   */
  async function notedSentence(): Promise<NotedSentence | undefined> {
    const plan = notedPlan(
      notedBandFloor(bandFloor, { conditions: entry.conditions, verdict }),
      entry.items,
    );
    if (plan.kind === "nothing-moved") {
      return { shown: plan.sentence, said: plan.sentence };
    }
    try {
      const stat = await itemBandWearStat({
        data: { itemId: plan.itemId, bandFloorC: plan.bandFloorC },
      });
      const worn = `${String(stat.worn)} of ${String(stat.total)}`;
      const band = bandForms(plan.bandFloorC, units.temp);
      // Said, it says what it is 1 of: "… is now on 1 of 1 runs in 38 to
      // 46 degrees" (#1634 A40, the owner, 2026-12-08). Drawn as it was.
      return {
        shown: `${plan.name} is now ${worn} in ${band.shown}.`,
        said: `${plan.name} is now on ${worn} runs in ${band.said}.`,
      };
    } catch {
      // The count did not come back; the save it would describe did land.
    }
    return undefined;
  }

  /**
   * Validated by the schema the server function validates with, not a copy of
   * its rules.
   *
   * The submit button is never `disabled` (§5): that drops focus and tells
   * nobody why nothing happened. The schema refuses with a reason instead.
   */
  const form = useFormSubmit({
    carry: "run",
    schema: submitVerdictInput,
    action: async (values) => submitVerdict({ data: values }),
    // Nothing here: the save is announced once, by Noted's own sentence,
    // when it lands (`notedAnnouncement` below). A "Verdict saved." first
    // was a second announcement of the same save.
    successMessage: "",
    labels: LABELS,
    onSuccess: async () => {
      setNoted({ sentence: await notedSentence() });
    },
  });

  const payload = () =>
    verdictPayload(entry, {
      verdict,
      audience,
      tags,
      flags,
      effort,
      seenRevision: given.seenRevision,
    });

  // After Log it the form becomes its own receipt (design round 20): the
  // answer stays on screen, read-only, and Noted takes the submit's place.
  const isLocked = noted !== undefined;

  const chosenFlags = chosenFlagsOf(flags);
  const chips = suggestChips({
    verdict,
    kit: entry.items,
    ...chipHistory(history?.signals),
    chosenFlags,
    chosenTags: tags,
  });

  /**
   * The answer stands still while Log it is saving it, so what the receipt
   * shows is what was sent (#2275).
   */
  function whileAnswering(change: () => void): void {
    if (!form.pending) change();
  }

  function setFlag(itemId: string, flag: ItemFlagChoice): void {
    whileAnswering(() => {
      setFlags((prev) => ({ ...prev, [itemId]: flag }));
    });
  }

  function toggleTag(tag: EntryTag): void {
    whileAnswering(() => {
      setTags((prev) => toggledIn(prev, tag));
    });
  }

  // A3b's answer, the sheet's and the page's: A3's own, not a copy.
  const answer = { flagFor, onFlag: setFlag, tags, onTag: toggleTag };
  const specifics = useSpecifics(step.push, {
    verdict,
    items: entry.items,
    answer,
    field: form.field,
  });

  /**
   * A chip toggles the one choice it names. A pressed garment chip goes
   * back to Fine, not to the other direction — un-choosing is all a second
   * tap on it can mean.
   */
  function toggleChip(chip: Chip, isPressed: boolean): void {
    if (chip.kind === "tag") toggleTag(chip.tag);
    else setFlag(chip.itemId, isPressed ? "none" : chip.flag);
  }

  return (
    <FlowStep step={LOG_FLOW.verdict}>
      <DeskSplit
        rail={
          <VerdictRail
            entry={entry}
            units={units}
            band={railBand(bandFloor, history)}
            clockZone={clockOf(entry, homeZone)}
          />
        }
      >
        <form
          method="post"
          ref={form.formRef}
          noValidate
          // `pb-8`: at the desk the shell has no tab bar to clear, and Log it
          // would sit flush on the page's bottom.
          className="mx-auto flex w-full max-w-panel flex-col gap-6 px-5 pt-6 pb-8 wide:max-w-column wide:px-0"
          onSubmit={(event) => {
            event.preventDefault();
            void form.submit(payload());
          }}
        >
          <PushFrame pushed={specifics.page}>
            <RunHeader
              entry={entry}
              units={units}
              clockZone={clockOf(entry, homeZone)}
            />
            <FormErrorSummary
              rows={form.summaryRows}
              onFocusField={form.focusField}
              summaryRef={form.summaryRef}
            />
            {/* One row at every width, never a stack: `grid-cols-5` cannot
                wrap, so a label breaks inside its own cell. A bare `fieldset`,
                not `FormField`: the row does not sit in a field box, and the
                header already asks the question. */}
            {/* Native radios in a `radiogroup` (Accessibility Contract rule
                05), so the browser handles arrows, space and Tab. */}
            <fieldset
              role="radiogroup"
              aria-labelledby={QUESTION_ID}
              className="m-0 flex flex-col gap-2 border-0 p-0 wide:max-w-panel"
            >
              <VerdictRow
                verdict={verdict}
                isLocked={isLocked}
                onChoose={(value) => {
                  whileAnswering(() => {
                    setVerdict(value);
                  });
                }}
              />
              <FieldMessage name="verdict" error={form.fieldErrors.verdict} />
            </fieldset>

            <HistoryLine
              history={history}
              bandFloor={bandFloor}
              units={units}
              isSaved={isLocked}
              run={{ conditions: entry.conditions, verdict }}
            />

            <VerdictChips
              chips={chips}
              chosenFlags={chosenFlags}
              chosenTags={tags}
              readOnly={isLocked}
              onToggle={toggleChip}
              onMore={specifics.onMore}
            />
            {specifics.sheet}

            <EffortField
              effort={effort.effort}
              watchRpe={effort.watchRpe}
              readOnly={isLocked}
              onPick={(next) => {
                whileAnswering(() => {
                  effort.pick(next);
                });
              }}
            />

            {isLocked ? (
              <NotedReceipt sentence={noted.sentence} />
            ) : (
              <>
                <AudiencePicker
                  audience={audience}
                  isVerified={isVerified}
                  onChange={(next) => {
                    whileAnswering(() => {
                      setAudience(next);
                    });
                  }}
                  field={form.field}
                  privateLine={privateLine}
                />

                <FormFailureBand
                  failure={form.failure}
                  onRetry={form.retry}
                  retryRef={form.retryRef}
                />
                <SubmitButton
                  label="Log it"
                  pendingLabel="Logging"
                  pending={form.pending}
                />
              </>
            )}
            {/* The screen's region, where Noted is drawn: reading down, the
                receipt is heard in its place, after the answer it is for,
                and not before the verdict row (#1639 A11, owner
                2026-12-08). */}
            <FormStatus>
              {noted === undefined
                ? form.status
                : notedAnnouncement(noted.sentence)}
            </FormStatus>
          </PushFrame>
        </form>
      </DeskSplit>
    </FlowStep>
  );
}

/**
 * The history line beneath the row, for a run with a band and counts
 * read; once the verdict saves, with this run counted in (`withThisRun`,
 * #1634 A4).
 */
function HistoryLine({
  history,
  bandFloor,
  units,
  isSaved,
  run,
}: Readonly<{
  history: { counts: Readonly<Record<number, number>> } | undefined;
  bandFloor: number | undefined;
  units: Units;
  isSaved: boolean;
  run: Parameters<typeof withThisRun>[2];
}>): JSX.Element | undefined {
  if (history === undefined || bandFloor === undefined) return undefined;
  return (
    <BandHistory
      counts={
        isSaved ? withThisRun(history.counts, bandFloor, run) : history.counts
      }
      bandFloor={bandFloor}
      units={units}
    />
  );
}

/**
The payload's per-item flags: "none" is the default and is not sent.
*/
function itemFlagsOf(
  items: Entry["items"],
  flags: Readonly<Record<string, ItemFlagChoice>>,
) {
  return items.map((item) => {
    // `=== "none"` alone: an item with no entry reads as undefined,
    // which is already the answer this returns for it.
    const flagValue = flags[item.itemId];
    return {
      itemId: item.itemId,
      flag: flagValue === "none" ? undefined : flagValue,
    };
  });
}

/**
 * The submission's payload, in the shape `submitVerdictInput` validates.
 * The `seenRevision` is the entry as A3 opened it (design 321, #1404).
 */
function verdictPayload(
  entry: Entry,
  answer: Readonly<{
    seenRevision: number;
    verdict: number | undefined;
    audience: WritableAudience;
    tags: ReadonlySet<EntryTag>;
    flags: Readonly<Record<string, ItemFlagChoice>>;
    effort: ReturnType<typeof useEffortPick>;
  }>,
) {
  const { effort } = answer;
  return {
    entryId: entry.id,
    verdict: answer.verdict,
    audience: answer.audience,
    tags: [...answer.tags],
    itemFlags: itemFlagsOf(entry.items, answer.flags),
    ...(effort.pickedByRunner && { effort: effort.effort }),
    seenRevision: answer.seenRevision,
  };
}

/**
 * The answer as the chip rule reads it: Fine is the default and is never
 * a chip, so "none" is simply not a choice here.
 */
function chosenFlagsOf(
  flags: Readonly<Record<string, ItemFlagChoice>>,
): Record<string, Flag> {
  const chosenFlags: Record<string, Flag> = {};
  for (const [itemId, flag] of Object.entries(flags)) {
    if (flag !== "none") chosenFlags[itemId] = flag;
  }
  return chosenFlags;
}

/**
 * What the chips read of this runner's history in the band: nothing, when
 * the run has no band — then the chips suggest no garment.
 */
function chipHistory(
  signals: BandSignals | undefined,
): Pick<Parameters<typeof suggestChips>[0], "records" | "tagUse"> {
  return {
    records: signals?.garments ?? {},
    tagUse: signals?.tagUse ?? {},
  };
}

/**
 * The answer being given, seeded from the entry: starting empty would show
 * every piece as unflagged, and saving again would silently clear flags the
 * runner had set.
 */
function useAnswer(entry: Entry) {
  const [verdict, setVerdict] = useState<number | undefined>(entry.verdict);
  // A stored string is one of A3's tags only once it is one, as on the
  // entry's own page (`tagsOf`): a retired tag is not sent back.
  const [tags, setTags] = useState<Set<EntryTag>>(
    () => new Set(entry.tags.filter((tag) => isOneOf(entryTags, tag))),
  );
  const [flags, setFlags] = useState<Record<string, ItemFlagChoice>>(() =>
    Object.fromEntries(
      entry.items.map((item) => [item.itemId, item.flag ?? "none"]),
    ),
  );
  // The entry's revision as A3 opened it (design 321, #1404), kept for the
  // page's life: A3 read again (the totals switch's refusal) brings a newer
  // one, and a save of the answer held here must not ride on it.
  const [seenRevision] = useState(entry.revision ?? 0);
  return { verdict, setVerdict, tags, setTags, flags, setFlags, seenRevision };
}

/**
 * Who sees the run, held at PRIVATE for an unconfirmed runner, so the group
 * never shows an audience D-50 will not save.
 */
function useHeldAudience(
  saved: Entry["audience"],
  isVerified: boolean,
): readonly [WritableAudience, (audience: WritableAudience) => void] {
  const [picked, setPicked] = useState<WritableAudience>(
    writableAudienceOf(saved),
  );
  return [isVerified ? picked : "private", setPicked];
}

/**
 * A3's verdict row: five native radios, each filling its cell (R-84 c).
 * Its own component so the form keeps under the complexity bar; the
 * choosing, locking and drawing of a cell are this row's alone.
 */
function VerdictRow({
  verdict,
  isLocked,
  onChoose,
}: Readonly<{
  verdict: number | undefined;
  isLocked: boolean;
  onChoose: (value: VerdictValue) => void;
}>): JSX.Element {
  return (
    <div
      // The board's name for this region (`data-part="verdict-row"`), so the
      // conformance run can diff the two directly.
      data-slot="verdict-row"
      className="grid grid-cols-5 gap-1"
    >
      {verdictScale.map((choice) => {
        const isChosen = verdict === choice.value;
        return (
          <label
            key={choice.value}
            // `target` at the site, not in `VERDICT_BASE`: the
            // `targets-and-focus` test follows constants one level only and
            // would not find it there.
            className={`target ${VERDICT_FOCUS} ${isChosen ? verdictChosen(choice.value) : VERDICT_RESTING}`}
          >
            <input
              type="radio"
              name="verdict"
              value={choice.value}
              // Announced as checked: the fill and the brackets are only drawn,
              // and the brackets are `aria-hidden` (rule 01).
              checked={isChosen}
              // Read-only once logged, and still focusable: rule
              // 07 bans `disabled`, and a receipt is for reading.
              aria-disabled={isLocked || undefined}
              onChange={() => {
                if (!isLocked) onChoose(choice.value);
              }}
              className={VERDICT_RADIO}
            />
            {isChosen ? (
              <span
                aria-hidden="true"
                className={`bracket-close-start ${BRACKET_BASE} left-1`}
              >
                [
              </span>
            ) : undefined}
            {choice.label}
            {isChosen ? (
              <span
                aria-hidden="true"
                className={`bracket-close-end ${BRACKET_BASE} right-1`}
              >
                ]
              </span>
            ) : undefined}
          </label>
        );
      })}
    </div>
  );
}

/**
 * Who sees this run: PRIVATE / SHARED / PUBLIC. Under the group, the line for
 * PRIVATE or PUBLIC when picked; SHARED's own sub-line says all it needs.
 *
 * The line is outside the labels, so a radio's name stays its label and
 * meaning. It describes the picked radio alone (`optionDescribedBy`): on the
 * others it would say what they do not do.
 *
 * For an unconfirmed runner the group is held at PRIVATE with nothing disabled:
 * SHARED or PUBLIC opens the confirm-email sheet without moving the selection,
 * and the line then describes every option, since it is why none but PRIVATE
 * takes.
 */
function AudiencePicker({
  audience,
  isVerified,
  onChange,
  field,
  privateLine,
}: Readonly<{
  audience: WritableAudience;
  isVerified: boolean;
  onChange: (audience: WritableAudience) => void;
  field: (name: string) => FieldProps;
  privateLine: (hintId: string) => ReactNode;
}>): JSX.Element {
  const askToConfirm = useUnconfirmedRefusal();
  const hasLine = audience === "private" || audience === "world";
  return (
    <div className="flex flex-col gap-2">
      <ChoiceList
        name="audience"
        legend={LABELS.audience}
        options={PICKED_AUDIENCES}
        optionLabels={AUDIENCE_LABELS}
        // R54·166.5: an option's label is MONO.sm.
        optionStep="sm"
        optionHints={AUDIENCE_HINTS}
        optionDescribedBy={(option) =>
          !isVerified || (hasLine && option === audience)
            ? SHARE_HINT_ID
            : undefined
        }
        value={audience}
        field={field}
        // Held, a change can only be a press on SHARED or PUBLIC: the
        // checked radio fires none. So every one asks for the address.
        onChange={(next) => {
          if (isVerified) onChange(next);
          else askToConfirm?.("share");
        }}
      />
      {audience === "private" ? privateLine(SHARE_HINT_ID) : undefined}
      {audience === "world" ? (
        <span id={SHARE_HINT_ID} className="text-small text-muted">
          {PUBLIC_PREVIEW_LINE}
        </span>
      ) : undefined}
    </div>
  );
}

/**
 * A3's rail at the desk (round 25): the run being judged, the kit worn on
 * it with each piece's record in the band, and the band history beneath,
 * read-only. *"The rail shows the kit being judged, with each piece's
 * record in the band, above the same band history as A2."*
 *
 * The records are the chips' own (`signals`), so the rail shows the
 * record a suggested flag comes from. With no band — no conditions — the
 * kit is listed alone and there is no history to show.
 */
function VerdictRail({
  entry,
  units,
  band,
  clockZone,
}: Readonly<{
  entry: Entry;
  units: Units;
  band: RailBand | undefined;
  clockZone: string | undefined;
}>): JSX.Element {
  const { conditions } = entry;
  return (
    <>
      <ThisRunCard run={{ ...entry, clockZone }} units={units} />
      <RailCard title="The kit you’re judging">
        <ul role="list" className="m-0 flex list-none flex-col gap-1 p-0">
          {entry.items.map((item) => (
            <li
              key={item.itemId}
              className="flex items-baseline justify-between gap-3"
            >
              <span className="text-body font-semibold">{item.name}</span>
              {band === undefined ? undefined : (
                <KitRecord
                  record={band.signals.garments[item.itemId]}
                  bandFloor={band.floor}
                  units={units}
                />
              )}
            </li>
          ))}
        </ul>
      </RailCard>
      {band === undefined || conditions === undefined ? undefined : (
        <BandRunsCard
          lead={() => "Before, in"}
          bandFloor={band.floor}
          runs={band.runs}
          units={units}
        />
      )}
    </>
  );
}

/**
The rail's band: its floor and the history read for it, or none without both.
*/
function railBand(
  bandFloor: number | undefined,
  history: { signals: BandSignals; runs: readonly BandRun[] } | undefined,
): RailBand | undefined {
  return bandFloor === undefined || history === undefined
    ? undefined
    : { floor: bandFloor, ...history };
}

interface RailBand {
  floor: number;
  signals: BandSignals;
  runs: readonly BandRun[];
}

/**
 * A piece's record in the band. A piece not worn in the band before has none,
 * so the line is absent.
 */
function KitRecord({
  record,
  bandFloor,
  units,
}: Readonly<{
  record: BandSignals["garments"][string] | undefined;
  bandFloor: number;
  units: Units;
}>): JSX.Element | undefined {
  if (record === undefined || record.total === 0) return;
  const dialed = String(record.dialed);
  const band = bandForms(bandFloor, units.temp);
  return (
    <Mono step="xs" className="shrink-0 text-muted">
      <Spoken
        shown={`${dialed}/${String(record.total)} dialed · ${band.shown}`}
        said={`${dialed} of ${runsLabel(record.total)} dialed in ${band.said}`}
      />
    </Mono>
  );
}

/**
 * A3b as a page pushed into the column at the desk, or a sheet below it. Never
 * both: they hold the same radios, and one form cannot hold two groups of one
 * name.
 */
function useSpecifics(
  push: { isPushed: boolean; onPush: () => void; onDone: () => void },
  body: Omit<ComponentProps<typeof SpecificsPage>, "back" | "onDone">,
): { page: ReactNode; sheet: ReactNode; onMore: () => void } {
  const [isOpen, setIsOpen] = useState(false);
  const onMore = (): void => {
    if (isAtDesk()) push.onPush();
    else setIsOpen(true);
  };
  if (push.isPushed) {
    return {
      page: (
        <SpecificsPage back={LABELS.verdict} onDone={push.onDone} {...body} />
      ),
      sheet: undefined,
      onMore,
    };
  }
  return {
    page: undefined,
    sheet: (
      <SpecificsSheet
        open={isOpen}
        onClose={() => {
          setIsOpen(false);
        }}
        {...body}
      />
    ),
    onMore,
  };
}
