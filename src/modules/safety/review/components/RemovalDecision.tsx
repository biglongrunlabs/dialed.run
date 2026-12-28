import { useEffect, useState } from "react";
import type { JSX, ReactNode } from "react";
import type { z } from "zod";

import {
  DeskForm,
  Mono,
  PickOne,
  QUIET_CANCEL,
  QuietAction,
  type DeskSubmit,
  useFormSubmit,
  useReturnFocus,
} from "../../../../ui";
import type { FormShell } from "../../../../ui";
import {
  removalReasonSchema,
  removalReasons,
  removalStatements,
} from "../../rules/contracts";
import type { RemovalReason } from "../../rules/contracts";
import type { ReviewSubjectType } from "../review";

/**
 * The Desk's decision to take something down, shared by a Review row and a
 * garment photo the copy search found.
 */

/**
 * A reason, as the Desk lists them: the sentence the author will read.
 * Keyed by value so `ChoiceField` shows the words and submits the key.
 */
const REASON_LABELS: Readonly<Record<RemovalReason, string>> =
  removalStatements;

/**
 * A review row's decision bar, submit first: one frame for a content row and
 * a flagged handle's (D-97).
 */
export function DecisionForm(
  props: Readonly<{
    form: FormShell;
    onSubmit: () => void;
    quiet: ReactNode;
    submit: DeskSubmit;
    last?: ReactNode;
    children: ReactNode;
  }>,
): JSX.Element {
  const { form, submit } = props;
  return (
    <DeskForm
      form={form}
      className="flex flex-col gap-2"
      onSubmit={props.onSubmit}
      submit={submit}
      also={
        <>
          {props.quiet}
          {props.last}
        </>
      }
    >
      {props.children}
    </DeskForm>
  );
}

/**
 * What a subject is called on the Desk: its type, except a garment's
 * photo (design 157), which the decision is about rather than the garment
 * — the garment stays in its owner's closet whatever is decided.
 */
export function subjectWord(subjectType: ReviewSubjectType): string {
  return subjectType === "garment" ? "garment photo" : subjectType;
}

/**
 * The decision a row may offer that takes no reason: **Approve**, where
 * something queued the subject, or **Clear photo**, where its file is
 * missing (D-157, design 167) and there is nothing to approve. Clear photo
 * is then the row's only decision (round 45 #100).
 */
export type Reasonless = "approve" | "clear";

const REASONLESS_LABELS: Readonly<Record<Reasonless, string>> = {
  approve: "Approve",
  clear: "Clear photo",
};

/**
 * One subject, and what a reviewer can do with it. **Remove** deletes a kit
 * or a photo and sends its author the reason; a product is hidden instead,
 * and a profile is left as it is. **Remove as suspected CSAM** deletes
 * a kit or a photo too, but keeps one copy out of every route's reach for
 * the preservation period, and tells nobody (D-70). Both need a reason.
 *
 * **Suspected CSAM asks again, in place**, with Cancel focused, because there
 * is no undo and this is the only check.
 *
 * `subject` names the subject in what is sent, and `schema` is the server
 * function's own. `onSettled` runs only once the server has said so: a remove
 * that failed must stay where the reviewer can try again.
 *
 * `refused` is a decision the server declined, which is not a failure:
 * pressing again would only be declined again, so its line stands where the
 * band would, with no Try again, and goes with the next press.
 */
export function RemovalDecision<TSchema extends z.ZodType, TResult>(
  props: Readonly<{
    schema: TSchema;
    subject: Readonly<Record<string, unknown>>;
    act: (values: z.output<TSchema>) => Promise<TResult>;
    refused?:
      { matches: (result: TResult) => boolean; line: string } | undefined;
    reasonless?: Reasonless | undefined;
    subjectType: ReviewSubjectType;
    owner: string | undefined;
    /**
    The id of the subject's line, for Remove and Approve.
    */
    describedBy?: string | undefined;
    onSettled: () => void;
  }>,
): JSX.Element {
  // The values a decision sends, before the subject that names it: a
  // reasonless decision, or a takedown with the picked reason.
  type Choice =
    | { action: Reasonless }
    | { action: "remove" | "quarantine"; reason: RemovalReason | undefined };
  // Nothing chosen is `undefined`, which the schema refuses with its own
  // message; the select sees it as the "—" option's value.
  const [reason, setReason] = useState<RemovalReason | undefined>();
  const [isAsking, setIsAsking] = useState(false);
  // Cancel in the question puts focus back on the press that asked it,
  // drawn afresh with the decision bar — not on the page.
  const askedFrom = useReturnFocus();
  const [refusedLine, setRefusedLine] = useState<string | undefined>();
  const { reasonless, refused, describedBy } = props;
  const form = useFormSubmit({
    carry: "page",
    schema: props.schema,
    action: props.act,
    onSuccess: props.onSettled,
    successMessage: "Decided.",
    ...(refused !== undefined && {
      refusal: {
        matches: refused.matches,
        answer: () => {
          setRefusedLine(refused.line);
        },
      },
    }),
  });

  function send(choice: Choice): void {
    setRefusedLine(undefined);
    void form.submit({ ...props.subject, ...choice });
  }

  if (isAsking) {
    return (
      <CsamQuestion
        form={form}
        subjectType={props.subjectType}
        owner={props.owner}
        onConfirm={() => {
          send({ action: "quarantine", reason });
        }}
        onCancel={() => {
          setIsAsking(false);
          askedFrom.restore();
        }}
      />
    );
  }

  const refusal =
    refusedLine === undefined ? undefined : (
      <p data-part="decision-refused" className="m-0 text-body">
        {refusedLine}
      </p>
    );

  // Round 45 #100: a missing file has nothing to judge and no evidence to
  // keep, so Clear photo is its only decision, as the chalk pill.
  if (reasonless === "clear") {
    return (
      <DeskForm
        form={{ ...form, status: refusedLine ?? form.status }}
        className="flex flex-col gap-2"
        onSubmit={() => {
          send({ action: reasonless });
        }}
        submit={{
          label: REASONLESS_LABELS[reasonless],
          pendingLabel: "Clearing",
        }}
      >
        {refusal}
      </DeskForm>
    );
  }

  return (
    <DecisionForm
      form={{ ...form, status: refusedLine ?? form.status }}
      onSubmit={() => {
        send({ action: "remove", reason });
      }}
      quiet={
        reasonless === undefined ? undefined : (
          <QuietAction
            label={REASONLESS_LABELS[reasonless]}
            describedBy={describedBy}
            onPress={() => {
              send({ action: reasonless });
            }}
          />
        )
      }
      submit={{ label: "Remove", pendingLabel: "Removing", describedBy }}
      last={
        <QuietAction
          label="Remove as suspected CSAM"
          buttonRef={askedFrom.ref}
          onPress={() => {
            // A press with no reason goes to the form, which refuses it
            // with the schema's own sentence on the field — asking a
            // question whose answer would only be refused after is worse.
            if (removalReasonSchema.safeParse(reason).success) {
              setIsAsking(true);
            } else {
              send({ action: "quarantine", reason });
            }
          }}
        />
      }
    >
      <PickOne<RemovalReason>
        name="reason"
        label="Why it comes down"
        options={removalReasons}
        optionLabels={REASON_LABELS}
        schema={removalReasonSchema}
        value={reason}
        onChange={setReason}
        field={form.field}
        error={form.fieldErrors.reason}
      />
      {refusal}
    </DecisionForm>
  );
}

/**
 * The second press, in place of the decision bar, **with Cancel focused**, so
 * a reviewer who pressed by mistake is one Enter from safety, never from the
 * quarantine.
 *
 * Removing suspected CSAM does not close the account (D-88), and the quiet
 * line says so, so the operator does not assume it did. The same form, so a
 * quarantine that fails shows its band here.
 */
function CsamQuestion({
  form,
  subjectType,
  owner,
  onConfirm,
  onCancel,
}: Readonly<{
  form: FormShell;
  subjectType: ReviewSubjectType;
  owner: string | undefined;
  onConfirm: () => void;
  onCancel: () => void;
}>): JSX.Element {
  // State rather than a ref, so the effect runs once the button exists.
  const [cancel, setCancel] = useState<HTMLButtonElement | undefined>();
  useEffect(() => {
    cancel?.focus();
  }, [cancel]);

  return (
    <DeskForm
      form={form}
      className="flex flex-col gap-2"
      onSubmit={onConfirm}
      submit={{ label: "Remove and report", pendingLabel: "Removing" }}
      also={
        <button
          ref={(node) => {
            setCancel(node ?? undefined);
          }}
          className={`target ${QUIET_CANCEL}`}
          type="button"
          onClick={onCancel}
        >
          Cancel
        </button>
      }
    >
      <Mono step="xs">Remove as suspected CSAM</Mono>
      <p className="m-0 text-body">
        Remove this {subjectWord(subjectType)} everywhere and keep the evidence
        for the report?
      </p>
      {owner === undefined ? undefined : (
        <p className="m-0 text-small text-quiet">
          @{owner}&apos;s account stays open. Closing it is a separate action on
          their Runners page.
        </p>
      )}
    </DeskForm>
  );
}
