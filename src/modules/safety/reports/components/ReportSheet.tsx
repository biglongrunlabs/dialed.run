import { Link } from "@tanstack/react-router";
import type { JSX } from "react";
import { useId, useState } from "react";

import {
  ChoiceList,
  ConfirmLink,
  FailureBand,
  FormErrorSummary,
  FormFailureBand,
  FormStatus,
  inFlight,
  Mono,
  PendingLabel,
  SECONDARY_PILL,
  Sheet,
  SheetFooter,
  SheetReceipt,
  Spoken,
  SubmitButton,
  TextField,
  useFormSubmit,
  useIdempotencyKey,
  Dotted,
} from "../../../../ui";
import {
  profileReportReasonLabels,
  profileReportReasons,
  REPORT_REFUSED,
  reportReasonLabels,
  reportReasons,
} from "../../rules/contracts";
import type { ReportReason, ReportSubjectType } from "../../rules/contracts";
import { fileReportInput } from "../../inputs";
import type { FileReportResult } from "../reports";
import { ElsewhereHelp } from "../../components/ElsewhereHelp";

/**
 * `SHEET_KIND`, below: a profile's labels are laid over W1's, so a value
 * both share ("harassment") reads in the profile's words.
 */
/**
 * What ChoiceList shows under a reason while it is the one picked: the
 * intimate-image reason's way out (round 37 #58k), for a runner who'd
 * rather not report from their account.
 */
const INTIMATE_DETAIL = { intimate: <IntimateHelp /> };

const SHEET_KIND = {
  entry: {
    reasons: reportReasons.map((reason): ReportReason => reason.value),
    labels: reportReasonLabels,
    legend: "What's wrong with it",
    hasNote: () => true,
  },
  // R57 (D-188 drawn): "Report @handle", its own question, and the note
  // only once Other is picked, under the list, as the entry sheet's.
  profile: {
    reasons: profileReportReasons.map((reason): ReportReason => reason.value),
    labels: { ...reportReasonLabels, ...profileReportReasonLabels },
    legend: "What's wrong with this profile",
    hasNote: (reason: ReportReason | undefined) => reason === "other",
  },
} as const;

/**
 * W1 · REPORT AN ENTRY.
 *
 * **The reasons are the artboard's sentences, not policy categories.** W1's
 * own note says so: "Reasons are written as sentences a runner would say,
 * not policy categories." They come from `rules/contracts` rather than being
 * retyped here, so the stored value and the label a runner reads can never
 * drift apart.
 *
 * **Nothing here animates and nothing is red.** The Motion Doctrine's
 * NEVER list covers the failure path, and pink is action rather than
 * failure — `FormFailureBand` owns what a failure looks like, the same as
 * every other form in the app.
 *
 * The consequence line and "what happens next" are load-bearing copy, not
 * reassurance: they are what makes filing a report cost the reporter
 * nothing, and each sentence is a promise the code keeps. A person reads
 * it (its subject goes in the review queue with the first report, whether
 * or not it is hidden yet, and the digest reports its depth). The entry
 * is hidden from your feed straight away (the report row itself is that
 * hide); the footer says both. They are never told who reported it
 * (the notice that theirs was hidden names nobody), which "what happens
 * next" keeps as its one sentence (R58·283).
 */
export interface ReportSubject {
  type: ReportSubjectType;
  id: string;
  /**
  One line naming what is reported: under an entry sheet's title, and in a
  profile's foot link.
  */
  label: string;
  /**
   * `label` as a screen reader should say it, where it holds a measure:
   * an entry's "6.2mi" is said "6.2 miles" (#1581). Absent, it is said as
   * drawn.
   */
  spokenLabel?: string | undefined;
  /**
   * Whose content it is, for the copy that names them. Absent when the
   * subject has no single author a runner would recognise — a product
   * name, say — and the copy then avoids inventing one.
   */
  authorName?: string | undefined;
  /**
   * The author's id: whom "Block without reporting" blocks, and how
   * `ReportAffordance` tells the viewer's own thing.
   */
  authorId?: string | undefined;
}

/**
 * Design 232: the server filed nothing, because the subject is gone (or
 * was never the reporter's to see) or the reporter is past today's
 * reports. The form's refusal, and the sentence it leaves on the sheet.
 */
function useReportRefusal() {
  const [status, setStatus] = useState<FileReportResult["status"]>();
  return {
    message: REPORT_REFUSED.get(status),
    /**
    The subject is gone: there is nothing left to report (R60·60e).
    */
    isGone: status === "not_found",
    refusal: {
      matches: (result: FileReportResult) => result.status !== "filed",
      answer: (result: FileReportResult) => {
        setStatus(result.status);
      },
    },
  };
}

export function ReportSheet({
  open,
  onClose,
  subject,
  canBlock,
  fileReport,
  blockRunner,
  onFiled,
}: Readonly<{
  open: boolean;
  onClose: () => void;
  subject: ReportSubject;
  /**
   * Whether to offer W1's "Send and block": only where the subject is a
   * person. Without an `authorName` it is not offered either.
   */
  canBlock: boolean;
  fileReport: (input: {
    data: {
      subjectType: ReportSubjectType;
      subjectId: string;
      reason: ReportReason;
      note?: string | undefined;
      alsoBlock?: boolean | undefined;
    };
  }) => Promise<FileReportResult>;
  /**
   * R55·214's "Block without reporting", on a profile's sheet: a block
   * with no reason, after its own confirm, carrying the key the sheet
   * minted (law 8b, #1405). Absent where there is nobody to block.
   */
  blockRunner?: BlockRunner | undefined;
  onFiled: () => void;
}>): JSX.Element {
  // `undefined`, not `""`, for "not chosen yet": ChoiceList and the schema
  // both read a missing reason that way.
  const [reason, setReason] = useState<ReportReason | undefined>();
  const [note, setNote] = useState("");
  // Which of W1's two buttons sent it (R54·166.6), so only that one shows
  // its in-flight label. Nothing until the first send.
  const [sentBy, setSentBy] = useState<"report" | "block">();
  // Round 42: an intimate-image report swaps the sheet for its receipt
  // rather than closing, so the other sites are said where it was sent.
  // It holds whether the report hid it, which the receipt says; nothing
  // until there is a receipt to show.
  const [receipt, setReceipt] = useState<{ isHidden: boolean }>();
  const refused = useReportRefusal();
  const blockKey = useIdempotencyKey();

  function finish(): void {
    onFiled();
    onClose();
  }

  const form = useFormSubmit({
    carry: "page",
    schema: fileReportInput(),
    action: (values) => fileReport({ data: values }),
    onSuccess: (filed) => {
      if (reason === "intimate") setReceipt({ isHidden: hasHidden(filed) });
      else finish();
    },
    successMessage: "Report sent.",
    labels: { reason: "What's wrong with it", note: "Anything else" },
    // The server refuses a reporter whose address is not confirmed
    // (round 26 #11; SAF-15; D-113). Not a success — nothing was filed, so
    // "Report sent." is never said and the sheet stays as it was — and not
    // a failure either: the root opens "Confirm your email first".
    confirmTrigger: "report",
    refusal: refused.refusal,
  });

  if (receipt !== undefined) {
    return (
      <ReceiptSheet open={open} isHidden={receipt.isHidden} onFinish={finish} />
    );
  }

  if (refused.isGone) {
    return (
      <GoneSheet
        open={open}
        onClose={onClose}
        label={titleOf(subject)}
        message={refused.message}
      />
    );
  }

  // The block offer names whom it blocks, so without a name there is none,
  // whatever `canBlock` says.
  const blockableName = blockableNameOf(canBlock, subject);

  const title = titleOf(subject);
  const isProfile = subject.type === "profile";
  const kind = SHEET_KIND[isProfile ? "profile" : "entry"];

  function send(which: "report" | "block"): void {
    // The submit guards itself, but the label would still move to the
    // other button mid-flight.
    if (form.pending) return;
    setSentBy(which);
    void form.submit({
      subjectType: subject.type,
      subjectId: subject.id,
      reason,
      ...sendOptions({
        note,
        noteShown: kind.hasNote(reason),
        canBlock: blockableName !== undefined,
        alsoBlock: which === "block",
      }),
    });
  }

  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <form
        method="post"
        ref={form.formRef}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          send("report");
        }}
      >
        <RefusalStatus status={form.status} message={refused.message} />
        <RefusalBand message={refused.message} />
        <FormErrorSummary
          rows={form.summaryRows}
          summaryRef={form.summaryRef}
          onFocusField={form.focusField}
        />

        <SubjectLine subject={subject} />

        {/* The explicit type argument stops inference widening `value` to
            `string`, which would let a reason that is not one compile. */}
        <ChoiceList<ReportReason>
          name="reason"
          legend={kind.legend}
          options={kind.reasons}
          optionLabels={kind.labels}
          optionDetail={INTIMATE_DETAIL}
          value={reason}
          onChange={setReason}
          field={form.field}
          error={form.fieldErrors.reason}
        />

        {kind.hasNote(reason) ? (
          <TextField
            name="note"
            label={<Dotted parts={["Anything else", "optional"]} />}
            value={note}
            onChange={setNote}
            field={form.field}
            error={form.fieldErrors.note}
            hint="One or two lines is plenty."
            autoComplete="off"
          />
        ) : undefined}

        <WhatHappensNext subject={subject} />

        <SheetFooter>
          <ConsequenceLine isProfile={isProfile} />
          <FormFailureBand
            failure={form.failure}
            onRetry={form.retry}
            retryRef={form.retryRef}
          />
          <SubmitButton
            label="Send report"
            pendingLabel="Sending"
            pending={isSentBy(form.pending, sentBy, "report")}
          />
          <BlockWays
            name={blockableName}
            pending={isSentBy(form.pending, sentBy, "block")}
            onSendAndBlock={() => {
              send("block");
            }}
            blockOnly={blockOnlyAct(
              subject.authorId,
              blockRunner,
              blockKey,
              finish,
            )}
          />
        </SheetFooter>
      </form>
    </Sheet>
  );
}

function ReceiptSheet({
  open,
  isHidden,
  onFinish,
}: Readonly<{
  open: boolean;
  isHidden: boolean;
  onFinish: () => void;
}>): JSX.Element {
  // The native close hands focus back to the Report link, which leads
  // nowhere now; it moves on once that has happened (round 42).
  const closeReceipt = () => {
    onFinish();
    globalThis.setTimeout(focusPageHeading, 0);
  };
  return (
    <Sheet
      open={open}
      onClose={closeReceipt}
      kicker="Report sent"
      label="Thanks for telling us."
    >
      <IntimateReceipt isHidden={isHidden} onDone={closeReceipt} />
    </Sheet>
  );
}

function isSentBy(
  isPending: boolean,
  sentBy: "report" | "block" | undefined,
  which: "report" | "block",
): boolean {
  return isPending && sentBy === which;
}

/**
 * The sheet once the subject is gone (R60·60e): the refusal, and Close
 * only. Reasons, Send report and the block ways would each be refused
 * again, so none is offered.
 */
function GoneSheet({
  open,
  onClose,
  label,
  message,
}: Readonly<{
  open: boolean;
  onClose: () => void;
  label: string;
  message: string | undefined;
}>): JSX.Element {
  return (
    <Sheet open={open} onClose={onClose} label={label}>
      <div className="flex flex-col gap-4">
        <RefusalStatus status="" message={message} />
        <RefusalBand message={message} />
        <button
          type="button"
          onClick={onClose}
          className={`target ${SECONDARY_PILL}`}
        >
          Close
        </button>
      </div>
    </Sheet>
  );
}

/**
 * The sheet's one status region (rule 08), which says a refusal's band
 * too: a refusal announces nothing of its own.
 */
function RefusalStatus({
  status,
  message,
}: Readonly<{
  status: string;
  message: string | undefined;
}>): JSX.Element {
  return (
    <FormStatus>
      {message === undefined ? status : `${REFUSED_KICKER}. ${message}`}
    </FormStatus>
  );
}

const REFUSED_KICKER = "Not sent";

/**
 * The sentence a refusal leaves on the sheet, or nothing before one.
 * No Try again: today's limit and a subject that is gone are each refused
 * again (R60·60e).
 */
function RefusalBand({
  message,
}: Readonly<{ message: string | undefined }>): JSX.Element | undefined {
  return message === undefined ? undefined : (
    <FailureBand kicker={REFUSED_KICKER} message={message} />
  );
}

function blockableNameOf(
  canBlock: boolean,
  subject: ReportSubject,
): string | undefined {
  return canBlock ? subject.authorName : undefined;
}

/**
 * What a send carries beyond the reason and the subject. A note typed under
 * Other and left when another reason was picked is not sent: the runner can
 * no longer see it. "Also block" is sent only where there is someone to
 * block.
 */
function sendOptions({
  note,
  noteShown,
  canBlock,
  alsoBlock,
}: Readonly<{
  note: string;
  noteShown: boolean;
  canBlock: boolean;
  alsoBlock: boolean;
}>): { note: string | undefined; alsoBlock: boolean | undefined } {
  return {
    note: note === "" || !noteShown ? undefined : note,
    alsoBlock: canBlock ? alsoBlock : undefined,
  };
}

/**
 * W1's second way to finish: "Send and block", with what blocking does
 * beneath it.
 *
 * **Its name is its visible words; the handle is its description.** A name
 * that does not contain the visible label fails WCAG 2.5.3, and a voice
 * user could not reach it.
 *
 * A button, not a second submit, so Enter in the note stays plain Send
 * report.
 */
function SendAndBlock({
  name,
  pending,
  onSend,
}: Readonly<{
  name: string;
  pending: boolean;
  onSend: () => void;
}>): JSX.Element {
  const consequenceId = useId();
  return (
    <>
      <button
        type="button"
        aria-describedby={consequenceId}
        {...inFlight(pending)}
        onClick={onSend}
        className={`target ${SECONDARY_PILL}`}
      >
        <PendingLabel
          label="Send and block"
          pendingLabel="Sending"
          pending={pending}
        />
      </button>
      <p
        id={consequenceId}
        data-part="block-consequence"
        className="m-0 text-small text-quiet"
      >
        Blocking hides all of @{name}&apos;s runs from you. They aren&apos;t
        told.
      </p>
    </>
  );
}

/**
 * The line under the title, naming what is reported: an entry's run. On a
 * profile that is the handle the title already says, so it goes.
 */
function SubjectLine({
  subject,
}: Readonly<{ subject: ReportSubject }>): JSX.Element | undefined {
  return subject.type === "profile" ? undefined : (
    <p className="m-0 text-micro text-quiet">
      {subject.spokenLabel === undefined ? (
        subject.label
      ) : (
        <Spoken shown={subject.label} said={subject.spokenLabel} />
      )}
    </p>
  );
}

/**
 * What the entry sheet's footer does not say: that the author is never
 * told who reported it. A profile's footer says that itself. Two strings,
 * because the verb changes with the subject ("@alex is", "They are").
 */
function WhatHappensNext({
  subject,
}: Readonly<{ subject: ReportSubject }>): JSX.Element | undefined {
  if (subject.type === "profile") return undefined;
  const neverTold =
    subject.authorName === undefined
      ? "They are never told who reported it."
      : `@${subject.authorName} is never told who reported it.`;
  return (
    <section className="flex flex-col gap-1 text-micro text-quiet">
      <h3>
        <Mono step="xs">What happens next</Mono>
      </h3>
      <p>{neverTold}</p>
    </section>
  );
}

/**
 * The footer's one line of what happens: W1's, or R55·214's on a
 * profile, where nothing is hidden.
 */
function ConsequenceLine({
  isProfile,
}: Readonly<{ isProfile: boolean }>): JSX.Element {
  return (
    <p data-part="report-consequence" className="m-0 text-small text-quiet">
      {isProfile
        ? "A person reads it within a day. They won't know it was you."
        : "A person reads it within a day. It's hidden from your feed right away."}
    </p>
  );
}

type BlockRunner = (input: {
  data: { userId: string; idempotencyKey: string };
}) => Promise<unknown>;

/**
 * R55·214's block with no report and no reason, as an act for its
 * confirm, or nothing where there is nobody to block or no way to. Every
 * try of one press sends one key; a block that landed takes a fresh one,
 * so a later block from the same sheet, after an Unblock, is its own.
 */
function blockOnlyAct(
  userId: string | undefined,
  blockRunner: BlockRunner | undefined,
  key: ReturnType<typeof useIdempotencyKey>,
  onBlocked: () => void,
): (() => Promise<void>) | undefined {
  if (userId === undefined || blockRunner === undefined) return undefined;
  return async () => {
    await blockRunner({ data: { userId, idempotencyKey: key.idempotencyKey } });
    key.rotate();
    onBlocked();
  };
}

/**
 * The ways to block, under Send report. "Block without reporting" is a
 * profile's only, and asks for a confirm but no reason.
 */
function BlockWays({
  name,
  pending,
  onSendAndBlock,
  blockOnly,
}: Readonly<{
  /**
  Whom a block would block; nothing to offer without one.
  */
  name: string | undefined;
  pending: boolean;
  onSendAndBlock: () => void;
  blockOnly: (() => Promise<void>) | undefined;
}>): JSX.Element | undefined {
  if (name === undefined) return undefined;
  return (
    <>
      <SendAndBlock name={name} pending={pending} onSend={onSendAndBlock} />
      {blockOnly === undefined ? undefined : (
        <ConfirmLink
          label="Block without reporting"
          tone="sheet"
          heading={`Block @${name}?`}
          body={`Blocking hides all of @${name}'s runs from you. They aren't told.`}
          verb="Block"
          pendingVerb="Blocking"
          kicker="Not blocked"
          state="confirm-block"
          act={blockOnly}
        />
      )}
    </>
  );
}

/**
 * The intimate-image reason's way out. Where else to go waits for the
 * receipt: here it would crowd the choice.
 */
function IntimateHelp(): JSX.Element {
  return (
    <p data-part="takedown-way-out" className="m-0 text-small">
      Rather not use your account?{" "}
      <Link
        to="/takedown"
        data-target="inline"
        className="font-bold text-ink underline underline-offset-4"
      >
        Report it without logging in
      </Link>
    </p>
  );
}

/**
 * W1's receipt for an intimate-image report (round 42): what happened,
 * what we owe, then where else to go, last after a hairline. Every other
 * reason closes the sheet on "Report sent." The head takes focus, so the
 * swap is read out; Done, or Esc, closes it.
 *
 * "Within a day" is the owner's word for the board's "today" (2026-10-29),
 * the promise the footer's consequence line makes.
 *
 * It says the image is hidden only when this report hid it (owner,
 * 2026-12-24). One past the day's hides at once only queues, and a repeat
 * says what it changed, which is nothing.
 */
function IntimateReceipt({
  isHidden,
  onDone,
}: Readonly<{ isHidden: boolean; onDone: () => void }>): JSX.Element {
  return (
    <SheetReceipt part="report-receipt" onDone={onDone}>
      <p className="m-0 text-body">
        {isHidden
          ? "It's hidden from everyone now. We'll review it within a day and keep it down if it breaks the rule."
          : "We'll review it within a day and take it down if it breaks the rule."}
      </p>
      <ElsewhereHelp />
    </SheetReceipt>
  );
}

/**
 * Where focus goes once the receipt closes: the page's heading, since the
 * page is one subject with no next item. A heading is not focusable by
 * default, so it is made reachable by script only.
 */
function focusPageHeading(): void {
  const heading = document.querySelector<HTMLElement>("h1");
  heading?.setAttribute("tabindex", "-1");
  heading?.focus();
}

/**
Whether a report that was filed hid what it is about.
*/
function hasHidden(result: FileReportResult): boolean {
  return "hiddenPendingReview" in result && result.hiddenPendingReview;
}

function titleOf(subject: ReportSubject): string {
  if (subject.authorName === undefined) return "Report this kit";
  return subject.type === "profile"
    ? `Report @${subject.authorName}`
    : `Report @${subject.authorName}'s kit?`;
}
