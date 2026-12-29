import { useState } from "react";
import type { JSX, ReactNode } from "react";

import type { z } from "zod";

import { isoDayOf } from "../../../../lib/contracts/age";
import { monthDayLabel, utc } from "../../../../lib/dates";
import { nowSeconds } from "../../../../lib/now";
import {
  Bracketed,
  CHALK_PILL,
  FormStatus,
  ListSection,
  Mono,
  QUIET_PILL,
  TextField,
  useFormSubmit,
  ACTION_BAR,
  DeskForm,
  RECORD_BAR,
  RECORD_PANEL,
  RecordHead,
} from "../../../../ui";
import type {
  CaseOverOutcome,
  CopyrightHoldSummary,
  CounterNoticeOutcome,
  CourtActionOutcome,
} from "../copyright-holds";
import {
  copyrightHoldInput,
  counterNoticeInputFor,
  RECEIVED_ON_COPY,
} from "../../inputs";
import { useSettled } from "../../components/use-settled";

type HoldAct<R, V = { holdId: string }> = (input: { data: V }) => Promise<R>;

interface HoldActs {
  readonly counterNotice: HoldAct<
    CounterNoticeOutcome,
    { holdId: string; receivedOn: string }
  >;
  readonly courtAction: HoldAct<CourtActionOutcome>;
  readonly caseOverDelete: HoldAct<CaseOverOutcome>;
  readonly caseOverRestore: HoldAct<CaseOverOutcome>;
}

/**
 * Review's copyright holds (D-130, D-146): what a copyright takedown keeps
 * hidden, soonest deletion first. Each end of a case is confirmed in place,
 * since neither can be undone. A settled row leaves the list, and the list
 * says what it did.
 */
export function CopyrightHolds({
  holds,
  ...acts
}: Readonly<{ holds: readonly CopyrightHoldSummary[] } & HoldActs>):
  JSX.Element | undefined {
  const { remaining, settle } = useSettled(holds, (hold) => hold.id);
  // What a settled row answered: the row has gone, so the list says it.
  const [said, setSaid] = useState("");
  if (holds.length === 0) return undefined;
  // Hidden from readers, since the region below says the same words. The
  // whole paragraph: hiding only its text leaves an empty one to read.
  const saidLine =
    said === "" ? undefined : (
      <p data-part="holds-said" aria-hidden="true" className="m-0 text-body">
        {said}
      </p>
    );
  return (
    <div data-part="copyright-holds" className="flex flex-col gap-2">
      {remaining.length === 0 ? undefined : saidLine}
      {/* Once the last hold settles, the section keeps its kicker over what
          it did, rather than leaving the line loose under Takedown (G-22). */}
      <ListSection
        title={`Copyright holds · ${String(remaining.length)}`}
        // The dot is drawn, never read aloud (#1126; #1639 A9).
        said={`Copyright holds, ${String(remaining.length)}`}
        items={remaining}
        hasCards
        whenEmpty={saidLine}
      >
        {(hold) => (
          <HoldRow
            key={hold.id}
            hold={hold}
            onSettled={(sentence) => {
              setSaid(sentence);
              settle(hold.id);
            }}
            {...acts}
          />
        )}
      </ListSection>
      {/* After the section, so once the last hold settles its sentence is
          heard under the kicker, not before the heading. Always mounted, so
          it says each sentence it is given. */}
      <FormStatus>{said}</FormStatus>
    </div>
  );
}

/**
Where the hold stands, in a line: what the sweep will do, and when.
*/
export function holdState(hold: CopyrightHoldSummary): string {
  if (hold.courtActionAt !== null) {
    return `court action ${monthDayLabel(hold.courtActionAt, utc())}: held until the case is over`;
  }
  if (hold.restoreAt !== null) {
    return `counter-notice received: back ${monthDayLabel(hold.restoreAt, utc())}`;
  }
  return `no counter-notice: deleted ${monthDayLabel(hold.purgeAt, utc())}`;
}

const COUNTER_NOTICE: Readonly<
  Record<CounterNoticeOutcome["outcome"], string>
> = {
  recorded: "Counter-notice recorded.",
  already: "A counter-notice is already recorded.",
  before_hidden: RECEIVED_ON_COPY.beforeHidden,
  gone: "This hold is settled: put back or deleted.",
};

const COURT_ACTION: Readonly<Record<CourtActionOutcome["outcome"], string>> = {
  recorded: "Court action recorded. It stays hidden until the case is over.",
  already: "A court action is already recorded.",
  no_counter_notice: "Record the counter-notice first.",
  gone: "This hold is settled: put back or deleted.",
};

/**
 * Each end of a case. `leaves` is where it leaves the held subject, for the
 * closing sentence.
 */
const CASE_OVER = {
  delete: {
    press: "Case over: delete",
    confirm: "Delete it for good? It can't be put back.",
    yes: "Delete it",
    leaves: "deleted",
  },
  restore: {
    press: "Case over: restore",
    confirm: "Put it back where it was?",
    yes: "Put it back",
    leaves: "back",
  },
} as const satisfies Record<
  string,
  { press: string; confirm: string; yes: string; leaves: string }
>;

/**
 * What either end answers. It names the subject, since the row has gone and
 * "It" would name nothing.
 */
function caseOverSentences(
  end: CaseEnd,
  subject: CopyrightHoldSummary["subjectType"],
): Readonly<Record<CaseOverOutcome["outcome"], string>> {
  return {
    recorded: `Case over. The ${subject} is ${CASE_OVER[end].leaves}.`,
    not_held: "Record the court action first.",
    gone: "This hold is settled: put back or deleted.",
  };
}

type CaseEnd = keyof typeof CASE_OVER;

/**
 * "Case over: delete" while another hold on the kit still keeps it: the
 * sweep deletes it once that hold ends. Built on call, so its words are not
 * static mutants.
 */
function deleteWaiting(subject: CopyrightHoldSummary["subjectType"]): string {
  return subject === "entry"
    ? "Case over. The entry is deleted once its photo's hold ends."
    : "Case over. The photo is deleted once its entry's hold ends.";
}

function caseOverSaid(
  sentences: Readonly<Record<CaseOverOutcome["outcome"], string>>,
  result: CaseOverOutcome,
  subject: CopyrightHoldSummary["subjectType"],
): string {
  return result.isWaiting === true
    ? deleteWaiting(subject)
    : sentences.recorded;
}

/**
 * The two presses. Restore takes the one chalk pill a bar has; Delete, which
 * destroys the material, is the outline pill. Both ask first.
 */
const CASE_ENDS: readonly CaseEnd[] = ["restore", "delete"];

const CASE_END_PILL: Readonly<Record<CaseEnd, string>> = {
  restore: CHALK_PILL,
  delete: QUIET_PILL,
};

function HoldRow({
  hold,
  onSettled,
  counterNotice,
  courtAction,
  caseOverDelete,
  caseOverRestore,
}: Readonly<
  {
    hold: CopyrightHoldSummary;
    onSettled: (sentence: string) => void;
  } & HoldActs
>): JSX.Element {
  // The row as the last action left it, so a recording shows at once.
  const [held, setHeld] = useState(hold);
  const [said, setSaid] = useState("");
  const recorded = (result: object): void => {
    setHeld({ ...held, ...result });
  };
  return (
    <li data-part="copyright-hold" className={RECORD_PANEL}>
      <HoldFacts held={held} />
      {/* What the last step did, as the row's state, above the next
          question rather than under its buttons (G-22). */}
      {said === "" ? undefined : (
        <p data-part="hold-said" className="m-0 text-body">
          {said}
        </p>
      )}
      <div data-part="hold-bar" className={RECORD_BAR}>
        {nextAction(held, {
          counter: (
            <CounterNotice
              held={held}
              act={counterNotice}
              onRecorded={recorded}
              onSaid={setSaid}
            />
          ),
          court: (
            <HoldAction
              values={{ holdId: held.id }}
              schema={copyrightHoldInput()}
              label="Court action filed"
              sentences={COURT_ACTION}
              act={courtAction}
              onRecorded={recorded}
              onSaid={setSaid}
            />
          ),
          caseOver: (
            <CaseOver
              holdId={held.id}
              subject={held.subjectType}
              acts={{ delete: caseOverDelete, restore: caseOverRestore }}
              onSettled={onSettled}
              onSaid={setSaid}
            />
          ),
        })}
      </div>
    </li>
  );
}

/**
 * The owner's strikes. The head names them by handle; one with no handle
 * is named here by account id, so a hold always says whose it is.
 */
export function ownerLine(held: CopyrightHoldSummary): string {
  const strikes = String(held.strikes);
  return held.ownerHandle === undefined
    ? `Owner ${held.ownerId} · strikes ${strikes}`
    : `Strikes ${strikes}`;
}

function HoldFacts({
  held,
}: Readonly<{ held: CopyrightHoldSummary }>): JSX.Element {
  return (
    <>
      <RecordHead
        naming={{
          subjectType: held.subjectType,
          subjectId: held.subjectId,
          owner: held.ownerHandle,
          tag: "Copyright hold",
        }}
        date={{
          part: "hidden-at",
          label: `Hidden ${monthDayLabel(held.hiddenAt, utc())}`,
        }}
      />
      <span className="flex flex-col gap-1">
        <span data-part="owner" className="text-micro text-quiet">
          <Mono step="xs">{ownerLine(held)}</Mono>
        </span>
        <span data-part="notice" className="text-micro text-ink">
          {held.notice}
        </span>
        <span data-part="hold-state" className="text-micro text-ink">
          <Bracketed>{holdState(held)}</Bracketed>
        </span>
      </span>
    </>
  );
}

function nextAction(
  held: CopyrightHoldSummary,
  actions: Readonly<{
    counter: JSX.Element;
    court: JSX.Element;
    caseOver: JSX.Element;
  }>,
): JSX.Element {
  if (held.counterNoticeAt === null) return actions.counter;
  if (held.courtActionAt === null) return actions.court;
  return actions.caseOver;
}

/**
 * "Counter-notice received": RECEIVED ON starts as today by the Desk's UTC
 * clock.
 */
function CounterNotice({
  held,
  act,
  onRecorded,
  onSaid,
}: Readonly<{
  held: CopyrightHoldSummary;
  act: HoldActs["counterNotice"];
  onRecorded: (result: CounterNoticeOutcome) => void;
  onSaid: (sentence: string) => void;
}>): JSX.Element {
  const [receivedOn, setReceivedOn] = useState(() => isoDayOf(nowSeconds()));
  return (
    <HoldAction
      values={{ holdId: held.id, receivedOn }}
      schema={counterNoticeInputFor(held.hiddenAt)}
      label="Counter-notice received"
      sentences={COUNTER_NOTICE}
      act={act}
      onRecorded={onRecorded}
      onSaid={onSaid}
      fields={(form) => (
        // As wide as the date it holds, not the column. The browser's own
        // date field, so its format is the browser's.
        <div data-part="received-on" className="w-fit">
          <TextField
            name="receivedOn"
            label="Received on"
            type="date"
            value={receivedOn}
            onChange={setReceivedOn}
            field={form.field}
            error={form.fieldErrors.receivedOn}
          />
        </div>
      )}
    />
  );
}

/**
 * The two ends of a case, and the confirm that replaces them. Not yet puts
 * the pair back, with focus on the press that asked.
 */
function CaseOver({
  holdId,
  subject,
  acts,
  onSettled,
  onSaid,
}: Readonly<{
  holdId: string;
  subject: CopyrightHoldSummary["subjectType"];
  acts: Readonly<Record<CaseEnd, HoldAct<CaseOverOutcome>>>;
  onSettled: (sentence: string) => void;
  onSaid: (sentence: string) => void;
}>): JSX.Element {
  const [asking, setAsking] = useState<CaseEnd | undefined>();
  // The press Not yet came back from, which takes focus when drawn.
  const [back, setBack] = useState<CaseEnd | undefined>();
  if (asking === undefined) {
    return (
      <span data-part="case-over" className={ACTION_BAR}>
        {CASE_ENDS.map((end) => (
          <button
            key={end}
            ref={end === back ? focusOn : undefined}
            type="button"
            className={`target ${CASE_END_PILL[end]}`}
            onClick={() => {
              setAsking(end);
            }}
          >
            {CASE_OVER[end].press}
          </button>
        ))}
      </span>
    );
  }
  const end = CASE_OVER[asking];
  const sentences = caseOverSentences(asking, subject);
  return (
    <div
      role="alertdialog"
      aria-label={end.confirm}
      data-part="case-over-confirm"
      // No rule of its own: the hold's bar around it already draws one.
      className="flex flex-col gap-3"
    >
      <p className="m-0 text-body text-ink">{end.confirm}</p>
      <HoldAction
        values={{ holdId }}
        schema={copyrightHoldInput()}
        label={end.yes}
        sentences={sentences}
        act={acts[asking]}
        onRecorded={(result) => {
          onSettled(caseOverSaid(sentences, result, subject));
        }}
        onSaid={onSaid}
        also={
          <button
            type="button"
            className={`target ${QUIET_PILL}`}
            onClick={() => {
              setBack(asking);
              setAsking(undefined);
            }}
          >
            Not yet
          </button>
        }
      />
    </div>
  );
}

/**
 * Attached only to the press Not yet returned to, so it focuses on mount.
 */
function focusOn(element: HTMLButtonElement | null): void {
  element?.focus();
}

/**
 * One Desk action on a hold. Its answer goes to the row (`onSaid`), which
 * keeps the sentence after a recording moves it on to its next action.
 */
function HoldAction<
  V extends { holdId: string },
  K extends string,
  R extends { readonly outcome: K | "recorded" },
>({
  values,
  schema,
  label,
  sentences,
  act,
  onRecorded,
  onSaid,
  fields,
  also,
}: Readonly<{
  values: V;
  schema: z.ZodType<V>;
  label: string;
  sentences: Readonly<Record<K | "recorded", string>>;
  act: HoldAct<R, V>;
  onRecorded: (result: R) => void;
  onSaid: (sentence: string) => void;
  fields?: (
    form: Pick<ReturnType<typeof useFormSubmit>, "field" | "fieldErrors">,
  ) => ReactNode;
  also?: ReactNode;
}>): JSX.Element {
  const form = useFormSubmit({
    carry: "page",
    schema,
    action: (submitted: V) => act({ data: submitted }),
    successMessage: sentences.recorded,
    refusal: {
      matches: (result: R) => result.outcome !== "recorded",
      answer: (result: R) => {
        onSaid(sentences[result.outcome]);
      },
    },
    onSuccess: (result: R) => {
      onSaid(sentences.recorded);
      onRecorded(result);
    },
  });
  return (
    <DeskForm
      form={form}
      className="flex flex-col gap-4"
      onSubmit={() => {
        void form.submit(values);
      }}
      submit={{ label, pendingLabel: "Recording" }}
      also={also}
    >
      {fields?.(form)}
    </DeskForm>
  );
}
