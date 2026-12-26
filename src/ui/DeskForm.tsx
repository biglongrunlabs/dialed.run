import { useId } from "react";
import type { JSX, ReactNode, Ref } from "react";

import type { z } from "zod";

import { Bracketed } from "./Bracketed";
import { dotted } from "./dotted";
import {
  ChoiceField,
  FormErrorSummary,
  FormFailureBand,
  FormStatus,
  NO_CHOICE,
  QUIET_PILL,
  SubmitButton,
} from "./form";
import { Mono, MONO_CASED_CLASS } from "./Mono";
import { shortId } from "./short-id";
import type { FieldProps, FormShell } from "./use-form-submit";

/**
 * A Desk's row of buttons: the chalk pill first, then outline pills, then
 * Cancel, side by side and wrapping on a narrow screen (round 44).
 */
export const ACTION_BAR = "flex flex-wrap items-center gap-3";

/**
 * The frame most Desk forms share (Form Contract): status, error summary,
 * fields, failure band directly above the action, then the action bar. Written
 * once so those forms cannot answer "the save failed" in different ways.
 */
export function DeskForm({
  form,
  onSubmit,
  title,
  className,
  children,
  submit,
  also,
}: Readonly<{
  form: FormShell;
  onSubmit: () => void;
  /**
  A panel's name, drawn as its heading and naming the form.
  */
  title?: string | undefined;
  className: string;
  children?: ReactNode;
  submit: { label: string; pendingLabel: string };
  /**
  The bar's other buttons, after the submit: a quiet action, Cancel.
  */
  also?: ReactNode;
}>): JSX.Element {
  const headingId = useId();
  return (
    <form
      ref={form.formRef}
      noValidate
      // Before hydration a press is the browser's own submit, and a GET would
      // put every field, such as a ban's reason, in the URL and the history. A
      // POST to a Desk page only renders it again: no Desk page with a form
      // has a server handler.
      method="post"
      aria-labelledby={title === undefined ? undefined : headingId}
      // A Desk form keeps the 620 column, on Review's and Runners' wide
      // pages too (168.3); on a column page it is already that wide.
      className={`${className} max-w-column`}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {title === undefined ? undefined : (
        <h2 id={headingId} className="m-0">
          <Mono step="xs">{title}</Mono>
        </h2>
      )}
      <FormStatus>{form.status}</FormStatus>
      <FormErrorSummary
        rows={form.summaryRows}
        summaryRef={form.summaryRef}
        onFocusField={form.focusField}
      />
      {children}
      <FormFailureBand
        failure={form.failure}
        onRetry={form.retry}
        retryRef={form.retryRef}
      />
      <div className={ACTION_BAR}>
        <SubmitButton
          tone="chalk"
          label={submit.label}
          pendingLabel={submit.pendingLabel}
          pending={form.pending}
        />
        {also}
      </div>
    </form>
  );
}

/**
 * One choice from a fixed list. Nothing chosen is `undefined`, which the
 * schema refuses with its own message; the select holds it as `NO_CHOICE`. A
 * pick is parsed through the schema.
 */
interface PickOneProps<T extends string> {
  name: string;
  label: string;
  options: readonly T[];
  optionLabels: Readonly<Record<T, string>>;
  schema: z.ZodType<T>;
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  field: (name: string) => FieldProps;
  error: string | undefined;
  /**
  `ChoiceField`'s: the options the list is ruled off before.
  */
  hairlinesBefore?: readonly T[] | undefined;
}

export function PickOne<T extends string>(
  props: Readonly<PickOneProps<T>>,
): JSX.Element {
  const { schema, value, onChange, ...choice } = props;
  return (
    <ChoiceField<T>
      {...choice}
      value={value ?? NO_CHOICE}
      onChange={(picked) => {
        onChange(schema.safeParse(picked).data);
      }}
    />
  );
}

/**
 * The card a Desk record sits in: a hold, a quarantine record, a takedown
 * block, a correction.
 */
export const RECORD_PANEL =
  "flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4";

/**
 * The rule above a record's bar, edge to edge: `-mx-4` undoes `RECORD_PANEL`'s
 * `p-4`.
 */
export const RECORD_BAR = "-mx-4 border-t border-hairline px-4 pt-3";

interface RecordNaming {
  readonly subjectType: string;
  readonly subjectId: string;
  readonly owner?: string | undefined;
  readonly tag: string;
}

/**
 * The head as one line for a screen reader, in the words' own case, dots said
 * as commas and brackets not said (D-150).
 */
function recordName({
  subjectType,
  subjectId,
  owner,
  tag,
}: RecordNaming): string {
  const whose = owner === undefined ? [] : [`@${owner}`];
  return `${dotted(subjectType, shortId(subjectId), ...whose).said} ${tag}`;
}

/**
 * The record's head: `KIND · id · @owner [TAG]`, the handle in its own case,
 * and the date at the right.
 */
export function RecordHead({
  naming,
  date,
}: Readonly<{
  naming: RecordNaming;
  /**
  The date's part name and its words ("Hidden Oct 23").
  */
  date: Readonly<{ part: string; label: string }>;
}>): JSX.Element {
  const { subjectType, subjectId, owner, tag } = naming;
  return (
    <span
      data-part="record-head"
      className="flex items-baseline justify-between gap-3 border-b border-hairline pb-3"
    >
      <span className={`min-w-0 truncate ${MONO_CASED_CLASS.sm} text-ink`}>
        {/* Drawn with the kind and tag in capitals, which takes spans; heard
            as one line from the copy beside it, since spans split what a
            screen reader hears and drop the space at their edge. */}
        <span aria-hidden="true" data-part="record-name-drawn">
          <span className="uppercase">{subjectType}</span>
          {` · ${shortId(subjectId)}`}
          {owner === undefined ? undefined : ` · @${owner}`}{" "}
          <Bracketed>{tag}</Bracketed>
        </span>
        <span className="sr-only">{recordName(naming)}</span>
      </span>
      <span data-part={date.part} className="shrink-0 text-muted uppercase">
        <Mono step="xs">{date.label}</Mono>
      </span>
    </span>
  );
}

/**
A Desk decision beside the row's submit (Keep, Decline): an outline pill.
*/
export function QuietAction({
  label,
  onPress,
  buttonRef,
}: Readonly<{
  label: string;
  onPress: () => void;
  buttonRef?: Ref<HTMLButtonElement> | undefined;
}>): JSX.Element {
  return (
    <button
      ref={buttonRef}
      className={`target ${QUIET_PILL}`}
      type="button"
      onClick={onPress}
    >
      {label}
    </button>
  );
}
