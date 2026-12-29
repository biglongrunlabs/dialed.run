import { Fragment, useId } from "react";
import type { ComponentProps, JSX, ReactNode, Ref, RefObject } from "react";

import { spokenFormOf } from "../lib/contracts";
import { Drawn } from "./heard-once";
import { Mono } from "./Mono";
import type { MonoStep } from "./Mono";
import { Spoken } from "./Spoken";
import { describedByFor, hintIdFor, messageIdFor } from "./use-form-submit";
import type {
  FieldOf,
  FieldProps,
  FormFailure,
  FormShell,
  SummaryRow,
} from "./use-form-submit";

/**
 * The render half of the Forms & failure contract (docs/product.md). Two rules
 * are easily lost:
 *
 * - A field error is marked, not reddened: border weight plus a hi-viz band.
 * Pink is action in this palette, never failure, and no mark is carried by hue
 * alone.
 * - Nothing in the failure path animates.
 *
 * Every class below is a T1 role, so dark pages and ink blocks need no variant
 * of their own except where one is written.
 * `test/architecture/palette-only.test.ts` keeps a fixed colour out of this
 * file.
 */

/**
 * Exactly one per form, permanently mounted — a live region that appears
 * only when it has something to say announces nothing at all.
 *
 * It carries one sentence on *every* outcome, including success, and the
 * focus move happens after. Announce, then move.
 */
export function FormStatus({ children }: Readonly<{ children?: string }>) {
  return (
    <div role="status" aria-live="polite" className="sr-only">
      {children}
    </div>
  );
}

/**
 * The `<form>` with its scaffolding: the one `FormStatus` region and the error
 * summary. `noValidate`, because the browser's own bubbles would fire before
 * the schema. `method="post"`: a press before hydration is the browser's own
 * submit, and it must carry the fields in a body, not the URL
 * (`test/architecture/forms-declare-a-method.node.test.ts`).
 */
export function FormElement({
  form,
  dataPart,
  onSubmit,
  children,
}: Readonly<{
  form: Pick<
    FormShell,
    "formRef" | "status" | "summaryRows" | "focusField" | "summaryRef"
  >;
  dataPart: string;
  onSubmit: () => void;
  children: ReactNode;
}>): JSX.Element {
  return (
    <form
      method="post"
      ref={form.formRef}
      noValidate
      data-part={dataPart}
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <FormStatus>{form.status}</FormStatus>
      <FormErrorSummary
        rows={form.summaryRows}
        onFocusField={form.focusField}
        summaryRef={form.summaryRef}
      />
      {children}
    </form>
  );
}

/**
 * The one sentence a field shows when it is wrong: a hi-viz band, never a
 * colour on the border alone. Exported for controls that do not fit
 * `FormField`'s box, such as a grid of toggles, so none marks an error its own
 * way.
 *
 * Not a live region: `FormStatus` announces, and of two firing at once one is
 * lost. The control's `aria-describedby` points at its `id`.
 */
export function FieldMessage({
  name,
  error,
  isHeard = false,
}: Readonly<{
  name: string;
  error: string | undefined;
  /**
   * Whether the screen's status region is saying this sentence now
   * (#1123): the message is then hidden from a reader's way through the
   * page, so it is heard once. The control still names it as its
   * description, which a hidden element it points at still gives.
   */
  isHeard?: boolean | undefined;
}>): JSX.Element | undefined {
  if (error === undefined) return undefined;
  return (
    <span
      id={messageIdFor(name)}
      aria-hidden={isHeard ? true : undefined}
      // The field's full width at every size, so two messages in a two-up
      // row line up (R55·179, 180).
      className="self-stretch bg-failure px-3 py-2 text-small text-accent-ink"
    >
      <ErrorWords message={error} />
    </span>
  );
}

/**
 * A schema's message as the board draws it, and said in words where the
 * drawing is marks a screen reader would read out — "3–20 … or _" is
 * "3 dash 20 … or underscore" (R-179). The server sends the plain string;
 * the said form is the contract's, looked up by it (`spokenFormOf`).
 *
 * Both halves sit inside `FieldMessage`'s span, so the description its
 * id names is the said sentence whole: the drawn half is `aria-hidden`.
 */
function ErrorWords({ message }: Readonly<{ message: string }>): ReactNode {
  const said = spokenFormOf(message);
  return said === undefined ? message : <Spoken shown={message} said={said} />;
}

interface LabelledFieldProps {
  /**
   * The control's `name`, which `FormErrorSummary` focuses it by. The hint and
   * message ids are built from it too, unless `FormField` is given an `id`.
   */
  name: string;
  /**
   * One sentence under the control, for what the answer is used for.
   *
   * A node, not only a string, for a sentence that is drawn one way and
   * said another — the username rule's "3–20 … _" (`Spoken`).
   */
  hint?: ReactNode;
  error?: string | undefined;
  children: ReactNode;
}

/**
 * What `FormField` and `FieldGroup` share. The caption is passed in because
 * the choice is not cosmetic: one control gets `<label htmlFor>`, and a group
 * gets `<legend>`, since a `for` naming a missing id is worse than no label.
 *
 * The hint hides while the field is failing: one of the two sentences would be
 * wrong. A control passed in raw must call `describedByFor` itself, so its
 * hint or message is heard with it.
 */
function FieldShell({
  name,
  caption,
  hint,
  error,
  isErrorHeard,
  children,
}: Readonly<
  LabelledFieldProps & {
    caption: ReactNode;
    isErrorHeard?: boolean | undefined;
  }
>): JSX.Element {
  return (
    <>
      {caption}
      {children}
      {hint !== undefined && error === undefined ? (
        <span id={hintIdFor(name)} className="text-micro text-muted">
          {hint}
        </span>
      ) : undefined}
      <FieldMessage name={name} error={error} isHeard={isErrorHeard} />
    </>
  );
}

/**
 * A control's `field` props, described by whichever of its hint and
 * message is showing and then by anything `field` already named
 * (`describedByFor`), for the controls here drawn inside a `FieldShell`.
 */
function described(
  props: FieldProps,
  controlId: string,
  sentences: Readonly<{ hint: ReactNode; error: string | undefined }>,
): FieldProps {
  return {
    ...props,
    "aria-describedby": describedByFor(
      controlId,
      sentences,
      props["aria-describedby"],
    ),
  };
}

/**
 * `field()`'s props, also described by one more sentence when there is
 * one — a single option's, which `described` then puts after the field's
 * own hint or message.
 */
export function alsoDescribedBy(
  props: FieldProps,
  id: string | undefined,
): FieldProps {
  if (id === undefined) return props;
  const named = props["aria-describedby"];
  return {
    ...props,
    "aria-describedby": named === undefined ? id : `${named} ${id}`,
  };
}

const LEGEND_CLASS = "mb-2 p-0 text-label";

// A legend that is a question, as O1's warm or cold one is, is TYPE.heading,
// directly over its answers (R55·227). A name stays mono.
const QUESTION_LEGEND_CLASS = "mb-2 p-0 font-display text-heading text-ink";

function legendClass(isHidden: boolean, isQuestion: boolean): string {
  if (isHidden) return "sr-only";
  return isQuestion ? QUESTION_LEGEND_CLASS : LEGEND_CLASS;
}

/**
 * A labelled group of controls with no field box: its members draw their own
 * boxes. Never wrap one in `field-box`, which takes the focus ring off its
 * descendants (`ui/a11y.css`): every button in the group would lose its ring.
 *
 * A `<legend>`, not a `<label htmlFor>`, since there is no one control to
 * point at. It is the group's only label, so it wears `--label` rather than
 * `--muted` (T1).
 *
 * The caller lays out the members: chips wrap, and the verdict's five columns
 * must not.
 */
function FieldGroup({
  name,
  legend,
  isLegendHeading,
  isQuestion,
  hint,
  error,
  children,
}: Readonly<
  LabelledFieldProps & {
    legend: ReactNode;
    isLegendHeading: boolean;
    isQuestion: boolean;
  }
>): JSX.Element {
  return (
    <fieldset
      // On each radio the group's hint would be heard with every one. A
      // message stays on each radio, because it corrects the answer.
      aria-describedby={
        hint !== undefined && error === undefined ? hintIdFor(name) : undefined
      }
      className="m-0 flex flex-col gap-2 border-0 p-0"
    >
      <FieldShell
        name={name}
        hint={hint}
        error={error}
        caption={
          <legend className={legendClass(isLegendHeading, isQuestion)}>
            {isQuestion ? legend : <Mono step="sm">{legend}</Mono>}
          </legend>
        }
      >
        {children}
      </FieldShell>
    </fieldset>
  );
}

/**
 * `FieldCaption`, below: a field's label, with `end` at its row's right.
 * `--label`, not `--muted`, which T1 bans from being a control's only label.
 */
/**
 * The id of a field's label, for a control beside the field that is read
 * with it: the password field's Show and log-in's Forgot it?, heard
 * "Show, Password" (#1637 A18; #1125's pattern, no new words).
 */
export function labelIdFor(controlId: string): string {
  return `${controlId}-label`;
}

function FieldCaption({
  controlId,
  label,
  end,
}: Readonly<{
  controlId: string;
  label: ReactNode;
  end: ReactNode;
}>): JSX.Element {
  const caption = (
    <label
      htmlFor={controlId}
      id={labelIdFor(controlId)}
      className="text-label"
    >
      <Mono step="sm">{label}</Mono>
    </label>
  );
  if (end === undefined) return caption;
  return (
    <div
      // A slot, not a part: a board's part order names what it draws,
      // and the label row is the field's own layout (Au2's order).
      data-slot="label-row"
      className="flex items-center justify-between gap-3"
    >
      {caption}
      {end}
    </div>
  );
}

/**
 * Something beside a field's box: CityFinder's Find button, the closet form's
 * reading mark. It sits in the box's row, not beside the whole field, so
 * `items-stretch` makes the two the same height with their edges level, and
 * the hint and message run under the pair.
 */
function BesideTheBox({
  action,
  children,
}: Readonly<{ action: ReactNode; children: JSX.Element }>): JSX.Element {
  return (
    <div data-part="field-row" className="flex items-stretch gap-2">
      <div className="grid min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export function FormField({
  name,
  id: controlId = name,
  label,
  hint,
  error,
  isErrorHeard,
  action,
  labelEnd,
  children,
}: Readonly<
  LabelledFieldProps & {
    /**
     * The control's id, which the label points at and the message is named
     * after. Defaults to `name`, which is right for a field that appears
     * once on a page; a field repeated on every row of a list takes a
     * per-instance one, or every row's label names the first row's control
     * (R-165). `TextField` and `ChoiceField` pass a `useId()`.
     */
    id?: string | undefined;
    /**
    Words, or `Spoken`'s drawn and said halves (`TextField`'s).
    */
    label: ReactNode;
    /**
    What sits beside the box: see `BesideTheBox`.
    */
    action?: ReactNode;
    /**
    A link at the label row's right: Au1's "Forgot it?" (A-06).
    */
    labelEnd?: ReactNode;
    /**
    Whether the status region is saying `error` now (`FieldMessage`'s `isHeard`).
    */
    isErrorHeard?: boolean | undefined;
  }
>): JSX.Element {
  const isInvalid = error !== undefined;
  // Weight is the signal: a 1px rule becomes 2px of ink. The second pixel is
  // an inset ring, a box-shadow, so the box does not grow.
  //
  // The 50 (`min-h-field`) is the height, with no vertical padding, so a
  // control can fill the box: a `<select>` that stretches is a 48px target.
  const box = (
    <div
      data-invalid={isInvalid ? "true" : undefined}
      // `field-box` (ui/a11y.css) moves the focus ring from the borderless
      // input to this box, the control's visible boundary. Which is why a
      // group does not get one: see `FieldGroup`.
      //
      // In dark the rest edge is `--hairline-2`, because `--hairline`
      // disappears against the panel.
      className={
        isInvalid
          ? "field-box flex min-h-field items-center rounded-field border border-ink inset-ring-1 inset-ring-ink bg-panel px-4 text-field"
          : "field-box flex min-h-field items-center rounded-field border border-hairline bg-panel px-4 text-field dark:border-hairline-2"
      }
    >
      {children}
    </div>
  );
  return (
    <div className="flex flex-col gap-2">
      <FieldShell
        name={controlId}
        hint={hint}
        error={error}
        isErrorHeard={isErrorHeard}
        caption={
          <FieldCaption controlId={controlId} label={label} end={labelEnd} />
        }
      >
        {action === undefined ? (
          box
        ) : (
          <BesideTheBox action={action}>{box}</BesideTheBox>
        )}
      </FieldShell>
    </div>
  );
}

/**
 * A text control's own props, wired: `field()`'s, described by the hint
 * or the message, with the per-instance id the label points at, and the
 * value with the change that reports it. One answer for the single-line
 * control and the many-line one, so neither can lose an attribute the
 * other keeps.
 */
function textControlProps(
  wiring: Readonly<{
    name: string;
    field: FieldOf;
    hint?: ReactNode;
    error?: string | undefined;
    value: string;
    onChange: (value: string) => void;
  }>,
  id: string,
) {
  const { name, field, hint, error, value, onChange } = wiring;
  return {
    ...described(field(name, id), id, { hint, error }),
    id,
    value,
    onChange: (event: Readonly<{ target: { value: string } }>) => {
      onChange(event.target.value);
    },
  };
}

/**
 * A single-line text control, wired: a missing `id`, `name` or
 * `aria-describedby` is silent, so none is left to the caller.
 *
 * The id is per instance, not the `name`: on a form repeated on every row of a
 * list, a `name`-built id points every label at the first row's input (R-165).
 *
 * The input has no border of its own: the box around it is the mark.
 */
export function TextField({
  name,
  label,
  value,
  onChange,
  field,
  error,
  isErrorHeard,
  hint,
  type = "text",
  autoComplete,
  list,
  action,
  placeholder,
  onBlur,
}: Readonly<{
  name: string;
  /**
  Words, or `Spoken`'s drawn and said halves: a correction's "How do you
  know? · optional", said with a comma (#1639 A9).
  */
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  field: FieldOf;
  error?: string | undefined;
  /**
  Whether the status region is saying `error` now (`FieldMessage`'s `isHeard`).
  */
  isErrorHeard?: boolean | undefined;
  hint?: ReactNode;
  type?: "text" | "email" | "password" | "url" | "date";
  placeholder?: string | undefined;
  /**
  Leaving the box, for a field checked then and not while typing (round 43 #93).
  */
  onBlur?: ((value: string) => void) | undefined;
  autoComplete?: string | undefined;
  /**
  The id of a `<datalist>` holding suggestions for this field.
  */
  list?: string | undefined;
  /**
  What sits beside the box, level with it: `FormField`'s `action`.
  */
  action?: ReactNode;
}>): JSX.Element {
  const id = useId();
  return (
    <FormField
      name={name}
      id={id}
      label={label}
      error={error}
      isErrorHeard={isErrorHeard}
      hint={hint}
      action={action}
    >
      <input
        {...textControlProps({ name, field, hint, error, value, onChange }, id)}
        type={type}
        autoComplete={autoComplete}
        list={list}
        placeholder={placeholder}
        onBlur={(event) => {
          onBlur?.(event.target.value);
        }}
        // A long link is one line, cut at its end while unfocused (#93).
        className="w-full border-none bg-transparent text-ellipsis"
      />
    </FormField>
  );
}

/**
 * A many-line text control, wired as `TextField` is: the bulk paste's "Product
 * links" box, one link a line. Mono, because it holds addresses. It does not
 * wrap: a wrapped link would read as two.
 */
interface TextAreaFieldProps {
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly field: FieldOf;
  readonly error?: string | undefined;
  readonly hint?: ReactNode;
  /**
  How many lines the box shows before it scrolls.
  */
  readonly rows: number;
  readonly placeholder?: string | undefined;
}

export function TextAreaField(props: TextAreaFieldProps): JSX.Element {
  const id = useId();
  return (
    <FormField
      name={props.name}
      id={id}
      label={props.label}
      error={props.error}
      hint={props.hint}
    >
      <textarea
        {...textControlProps(props, id)}
        rows={props.rows}
        wrap="off"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder={props.placeholder}
        className="w-full resize-none self-stretch border-none bg-transparent py-3 font-mono text-mono-md"
      />
    </FormField>
  );
}

/**
 * The summary, at two or more field errors only.
 *
 * One error focuses its field instead — a summary listing a single row is
 * a step between the user and the fix. Its rows are buttons, not anchors:
 * a form is not a document, and the target is a control, not a location.
 */
export function FormErrorSummary({
  rows,
  onFocusField,
  summaryRef,
}: Readonly<{
  rows: readonly SummaryRow[];
  onFocusField: (name: string) => void;
  summaryRef: RefObject<HTMLDivElement | null>;
}>): JSX.Element | undefined {
  if (rows.length < 2) return undefined;
  return (
    <div
      ref={summaryRef}
      tabIndex={-1}
      className="flex flex-col gap-2 border border-ink p-4"
    >
      <Mono step="xs">Nothing saved</Mono>
      <span className="text-body">{rows.length} fields need a fix.</span>
      <ul role="list" className="m-0 flex list-none flex-col gap-2 p-0">
        {rows.map((row) => (
          <li key={row.name}>
            <button
              type="button"
              onClick={() => {
                onFocusField(row.name);
              }}
              // The 44 target grows by padding against an equal negative
              // margin, which adds no layout height.
              className="target -my-3 cursor-pointer border-none bg-transparent px-0 py-3 text-left text-body underline underline-offset-4"
            >
              {typeof row.label === "string" ? (
                row.label
              ) : (
                <Spoken {...row.label} />
              )}{" "}
              — <ErrorWords message={row.message} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The state tints: hovered or pressed, on an `--action` or an ink fill. A
 * state, never a resting surface. Not on an `aria-disabled` button, where it
 * would invite a press the handler holds. Exported for a fill drawn by hand.
 */
export const ACTION_HOVER_CLASS =
  "not-aria-disabled:hover:bg-action-hover not-aria-disabled:active:bg-action-hover";
export const INK_HOVER_CLASS =
  "not-aria-disabled:hover:bg-ink-hover not-aria-disabled:active:bg-ink-hover";
/**
 * The ink tint on a chosen thing's ink fill (Round 20, A3 rule 1: "Chosen
 * = ink fill, ink-hover on press"): a pressed toggle, and a checked
 * option's label. Two because Tailwind reads each variant whole.
 */
export const PRESSED_INK_HOVER_CLASS =
  "aria-pressed:hover:bg-ink-hover aria-pressed:active:bg-ink-hover";
const CHECKED_INK_HOVER_CLASS =
  "has-[:checked]:hover:bg-ink-hover has-[:checked]:active:bg-ink-hover";

/**
 * A failure band's own button: a small ink pill that hugs its words at every
 * width, since the band is a notice, not its surface's primary. The site
 * writes `target` beside it. Exported because the closet's photo band composes
 * its own.
 */
export const BAND_PILL = `cursor-pointer rounded-pill border border-ink bg-ink px-4 py-3 text-body font-bold text-ground ${INK_HOVER_CLASS}`;

/**
 * The second way on beside a band's button (the photo band's Pick
 * another): the same size with the secondary's hairline edge,
 * `--hairline-2` in dark (R57·262).
 */
export const BAND_SECONDARY_PILL =
  "cursor-pointer rounded-pill border border-hairline bg-transparent px-4 py-3 text-body font-semibold text-ink dark:border-hairline-2";

/**
 * The band that says something failed and the fix is not in any field. A
 * form's sits directly above its submit button (`FormFailureBand`); a
 * control's sits directly under the control and opens with the state still
 * true, "Still blocked" (`ControlFailureBand`).
 *
 * Never a toast or a timer, which would take the retry away. No hi-viz: yellow
 * means "the fix is here", and it isn't.
 *
 * The conformance specs find it by `data-part` and `data-state`.
 */
export function FailureBand({
  kicker,
  message,
  onRetry,
  retryLabel = "Try again",
  retryRef,
  part = "failure-band",
  state = "failed",
  children,
  isHeard = false,
  isKickerUnheard = false,
  messageId,
}: Readonly<{
  kicker: string;
  message: string;
  /**
   * Try again. Left out where pressing again cannot fix it — a refusal, or
   * a change that already loaded what the next press needs — and the band
   * ends in `children`, or nothing.
   */
  onRetry?: (() => void) | undefined;
  /**
   * What the retry says. "Reload" where only loading the document again can
   * help: the root crash, and a script that failed to load.
   */
  retryLabel?: "Try again" | "Reload";
  retryRef?: RefObject<HTMLButtonElement | null> | undefined;
  /**
   * The `data-part` the band's board draws it under. `control-failure` is for
   * some bands under a single control: Google's, the Theme row's, a refused
   * rename's.
   */
  part?: "failure-band" | "control-failure";
  /**
  Which failure this is, for a screen that draws more than one.
  */
  state?: string;
  /**
  What ends the band besides Try again: the link to the page that fixes it.
  */
  children?: ReactNode;
  /**
   * Whether the screen's status region is saying the band's words now
   * (#1123): they are hidden from a reader's way through the page while it
   * does, and come back when it moves on. Try again is never hidden.
   */
  isHeard?: boolean | undefined;
  /**
   * Whether the page's heading already says the kicker, as X2's "Closet
   * didn't load" does (#1121): drawn, and not said twice.
   */
  isKickerUnheard?: boolean | undefined;
  /**
   * The message's id, for a retry outside the band that is read with it:
   * Au4's primary, which becomes Try again (#1639 A12). The band's own Try
   * again points at it either way.
   */
  messageId?: string | undefined;
}>): JSX.Element {
  const ownId = useId();
  const id = messageId ?? ownId;
  return (
    <div
      data-part={part}
      data-state={state}
      className="flex flex-col items-start gap-3 border border-ink p-4"
    >
      <Mono step="xs" isUnheard={isHeard || isKickerUnheard}>
        {kicker}
      </Mono>
      <Drawn id={id} isHeard={isHeard} className="text-body">
        {message}
      </Drawn>
      {onRetry === undefined ? undefined : (
        <button
          ref={retryRef}
          type="button"
          // Says what it retries, even while the band's own copy is hidden.
          aria-describedby={id}
          onClick={onRetry}
          className={`target ${BAND_PILL}`}
        >
          {retryLabel}
        </button>
      )}
      {children}
    </div>
  );
}

/**
 * Nothing was saved and the fix is not in the form — the form's case of
 * `FailureBand`. The values are never cleared, so `Try again` resubmits
 * exactly what was typed.
 */
export function FormFailureBand({
  failure,
  onRetry,
  retryRef,
}: Readonly<{
  failure: FormFailure | undefined;
  onRetry: () => void;
  retryRef?: RefObject<HTMLButtonElement | null> | undefined;
}>): JSX.Element | undefined {
  return (
    <ControlFailureBand
      failure={
        failure && {
          kicker: "Nothing saved",
          message: failure.message,
          isHeard: failure.isHeard,
        }
      }
      onRetry={onRetry}
      retryRef={retryRef}
    />
  );
}

/**
 * What a control that failed says: the state still true, and why.
 */
export interface ControlFailure {
  kicker: string;
  message: string;
  /**
   * A refusal in the server's own words (`lib/control-refusal`), which
   * pressing again cannot change: its band has no Try again (Round 60).
   */
  isRefused?: boolean | undefined;
  /**
  Whether the status region is saying it now (`FailureBand`'s `isHeard`).
  */
  isHeard?: boolean | undefined;
}

/**
 * A control's case of `FailureBand` — see `useControlAction`, which
 * produces the failure this renders.
 */
export function ControlFailureBand({
  failure,
  onRetry,
  retryRef,
}: Readonly<{
  failure: ControlFailure | undefined;
  onRetry: () => void;
  retryRef?: RefObject<HTMLButtonElement | null> | undefined;
}>): JSX.Element | undefined {
  if (failure === undefined) return undefined;
  return (
    <FailureBand
      kicker={failure.kicker}
      message={failure.message}
      onRetry={failure.isRefused === true ? undefined : onRetry}
      retryRef={retryRef}
      isHeard={failure.isHeard}
    />
  );
}

/**
 * The two attributes a control wears while its work is in flight. Never
 * `disabled`, which drops the element from the tab order and hides why it is
 * unavailable (rule 07): the guard against a second press is the handler's.
 *
 * A pair, because one alone misleads: `aria-disabled` never says why, and
 * `aria-busy` still invites the press. `|| undefined`, so an idle control
 * carries no `aria-busy="false"`.
 */
export function inFlight(isPending: boolean): {
  "aria-disabled": true | undefined;
  "aria-busy": true | undefined;
} {
  return {
    "aria-disabled": isPending || undefined,
    "aria-busy": isPending || undefined,
  };
}

/**
 * A control's label, and what it says instead while it is working. Both occupy
 * one grid cell, so the control does not resize when it flips.
 *
 * The breathing brackets are the waiting device, not the notation for measured
 * values, so they are `aria-hidden` and the verb is not. The verb is the
 * resting one in -ing, never "Loading" or "Please wait".
 */
export function PendingLabel({
  label,
  pendingLabel,
  pending,
  align = "center",
  isReserved = true,
}: Readonly<{
  label: ReactNode;
  /**
  The words in flight, inside the breathing brackets: text, or `Spoken`'s
  drawn and said halves (`SlowLabel`'s posted line, #1633 A53).
  */
  pendingLabel: ReactNode;
  pending: boolean;
  /**
   * Whether the resting word holds the in-flight label's width, so nothing
   * moves on a press. A pill that must hug its word says no.
   */
  isReserved?: boolean | undefined;
  /**
   * Where the shorter label sits in the longer one's width. A text control
   * flush to a column's edge names that edge, or its word floats inward.
   */
  align?: PendingAlign | undefined;
}>): JSX.Element {
  if (!isReserved)
    return pending ? <PendingWords label={pendingLabel} /> : <>{label}</>;
  return (
    <span className={PENDING_ALIGN[align]}>
      <span
        className="[grid-area:1/1]"
        // `undefined`, not `"visible"`: they render the same, so the literal
        // would be an unkillable mutant.
        style={{ visibility: pending ? "hidden" : undefined }}
      >
        {label}
      </span>
      {/* Inline, not a flex row: there, words that wrap take the whole
          width and push `]` to the far edge. */}
      <span
        className="[grid-area:1/1]"
        style={{ visibility: pending ? undefined : "hidden" }}
      >
        <PendingWords label={pendingLabel} />
      </span>
    </span>
  );
}

/**
 * Words between their breathing brackets: a control's in-flight verb, or,
 * hanging, a slow link's label (`SlowLabel`).
 *
 * Hanging brackets take no room in the line, so the words stay where they
 * are at rest (#2477). Each is out of the flow with no inset, which leaves
 * it where the line would have put it: the closing one after the last word,
 * wrapped or not, and the opening one drawn back by its own width, into
 * the space before the first.
 */
export function PendingWords({
  label,
  isHanging = false,
}: Readonly<{
  label: ReactNode;
  isHanging?: boolean | undefined;
}>): JSX.Element {
  return (
    <>
      <span
        className={
          isHanging ? "breathe absolute -translate-x-full pr-1" : "breathe mr-1"
        }
        aria-hidden="true"
      >
        [
      </span>
      {label}
      <span
        className={isHanging ? "breathe absolute pl-1" : "breathe ml-1"}
        aria-hidden="true"
      >
        ]
      </span>
    </>
  );
}

type PendingAlign = "start" | "center" | "end";

const PENDING_ALIGN: Readonly<Record<PendingAlign, string>> = {
  start: "grid items-center justify-items-start",
  center: "grid place-items-center",
  end: "grid items-center justify-items-end",
};

/**
 * A button's width in a column (R54·167.2): full below 720, and from there it
 * hugs its label, 200 minimum. In a sheet or the signed-out panel, both 390
 * columns, it stays full width, since hugging there leaves ragged buttons.
 *
 * The hug is a width (`w-fit`), not `self-start`, which would pin each button
 * to a row's top; a row can still centre buttons of different heights.
 *
 * One primary per surface, by its kind (`SUBMIT_TONE`): `action` for the
 * product flow, `ink` for account, settings and confirms, `chalk` for the
 * Desk, where nothing should pull the operator toward a removal. A few screens
 * off the Desk use `chalk` too.
 */
const HUG_WIDE_CLASS =
  "w-full wide:w-fit wide:min-w-50 wide:in-data-[slot=sheet]:w-full wide:in-data-[slot=signed-out-panel]:w-full";

/**
 * The ink pill and the hairline pill as looks, with no width rule: what
 * each is wherever it is drawn. A column's button adds 167.2's width
 * (`SUBMIT_TONE`); a pill beside a name does not (`INK_PILL_INLINE`).
 */
const INK_FACE = `items-center justify-center rounded-pill border-none bg-ink px-6 font-bold text-ground ${INK_HOVER_CLASS}`;
const INK_LOOK = `min-h-control ${INK_FACE}`;
const SECONDARY_LOOK =
  "min-h-control items-center justify-center rounded-pill border border-hairline bg-transparent px-6 font-semibold text-ink dark:border-hairline-2";

const SUBMIT_TONE = {
  action: `grid min-h-13 place-items-center rounded-card border-none bg-action px-6 font-display uppercase text-accent-ink ${ACTION_HOVER_CLASS} ${HUG_WIDE_CLASS}`,
  chalk: `inline-flex min-h-11 items-center justify-center self-start rounded-pill border-none bg-ink px-5 font-bold text-ground ${INK_HOVER_CLASS}`,
  ink: `flex ${INK_LOOK} ${HUG_WIDE_CLASS}`,
  /**
   * The secondary, on every surface (R54·167.1): a hairline pill with the
   * primary's width rule. Never alone: a lone action is the primary. In dark
   * its edge is `--hairline-2`, since `--hairline` on `--panel` is close to
   * invisible.
   */
  secondary: `flex ${SECONDARY_LOOK} ${HUG_WIDE_CLASS}`,
  /**
   * The secondary that hugs its label at every width (AC2a, R58·295):
   * P2.5's Save, with "Brand alone is enough." beside it on a phone too.
   * From 720 it is the secondary as above.
   */
  hugging: `flex w-fit ${SECONDARY_LOOK} wide:min-w-50`,
} as const;

/**
 * The secondary as a class, for a press that is not a form's submit:
 * Keep it, Send and block. The site writes `target` beside it, where the
 * hit-area check reads each site's class.
 */
export const SECONDARY_PILL = `cursor-pointer text-body ${SUBMIT_TONE.secondary}`;

/**
 * The chalk pill as a class, for a press that is not a form's submit. The site
 * writes `target` beside it.
 */
export const CHALK_PILL = `cursor-pointer text-body ${SUBMIT_TONE.chalk}`;

/**
 * The account and confirm primary as a class, for a press that is not a
 * form's submit: a confirm sheet's verb, Keep my account (R54·167.1).
 * The site writes `target` beside it, as it does for `CHALK_PILL`.
 */
export const INK_PILL = `cursor-pointer text-body ${SUBMIT_TONE.ink}`;

/**
 * The product flow's primary as a class, for a press that is not a form's
 * submit: P3's "I have a run to upload" (R54·167.1). The site writes
 * `target` beside it, as it does for the pills.
 */
export const ACTION_PRIMARY = `cursor-pointer text-body ${SUBMIT_TONE.action}`;

/**
 * The ink pill and its secondary where they are not a column's buttons
 * (R61·334.3): Follow and Following beside a runner's name, the public
 * frame's way into the app. The same two looks without 167.2's width
 * rule, so each hugs its words at every width; a site that must not shift
 * holds its own width. The site writes `target` beside it.
 */
export const INK_PILL_INLINE = `inline-flex cursor-pointer text-body ${INK_LOOK}`;
export const SECONDARY_PILL_INLINE = `inline-flex cursor-pointer text-body ${SECONDARY_LOOK}`;

/**
 * The ink pill in a bar: 44, as every pill in a bar is, whatever its kind
 * (R62·347.1). The public pages' Open in the app. The site writes
 * `target` beside it.
 */
export const BAR_INK_PILL = `inline-flex min-h-11 cursor-pointer text-body ${INK_FACE}`;

/**
 * The pink pill (R61·334.1): the shell's and marketing's one ask. Pink
 * fill, ink text, Archivo 700 at TYPE.body, 44 high, SPACE[6] a side, one
 * size: the bars' launcher and Request access, Landing's, the invite
 * card's, the profile's Log a run and the shade sheet's Use this. Not the
 * product flow's primary, which is `ACTION_PRIMARY`'s caps card.
 * `text-accent-ink`, not `text-ink`: text on `--action` is always the
 * fixed ink, on every ground. It always hugs its words (R62·347.3). The
 * site writes `target` beside it.
 */
export const ACTION_PILL = `inline-flex min-h-11 w-fit cursor-pointer items-center justify-center rounded-pill border-none bg-action px-6 text-body font-bold text-accent-ink ${ACTION_HOVER_CLASS}`;

/**
 * A page's own pink pill, where the bar shows one from 720 (R62·343: one
 * `ACTION_PILL` a screen, and the bar's counts). Pink below 720, and from
 * there the ink pill as a column draws it: 48, at least 200 wide. The own
 * profile's Log a run, the invite card's and /how-it-works' Request
 * access. The site writes `target` beside it.
 */
export const ACTION_PILL_UNTIL_WIDE = `${ACTION_PILL} wide:min-h-control wide:min-w-50 wide:bg-ink wide:text-ground wide:not-aria-disabled:hover:bg-ink-hover wide:not-aria-disabled:active:bg-ink-hover`;

/**
 * A round button that is its glyph (R61·334.4). The ruling draws it with no
 * fill; both of its sites sit on a photo, where an ink glyph has nothing to
 * read against, so it keeps the ground under it. The site writes `target` and
 * the name.
 */
export const ICON_BUTTON =
  "grid size-11 cursor-pointer place-items-center rounded-pill border border-hairline bg-ground p-0 text-ink aria-disabled:text-quiet dark:border-hairline-2";

/**
 * A chip that is pressed, not a radio's label (R61·334.2). Ink when picked,
 * never hue, which the site says with `aria-pressed`. The site writes `target`
 * beside it, and puts its words in a `Mono`.
 */
export const CHIP = `inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill border border-hairline bg-transparent px-4 text-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-ground ${PRESSED_INK_HOVER_CLASS}`;

/**
 * The 44 hairline pill, where a row holds a press that must stay quiet: a
 * list row's Follow (R55·217), and the Desk's decisions below. Bold, the
 * secondary's edge, `--hairline-2` in dark (R57·262). The site writes
 * `target` beside it.
 */
export const LIST_PILL =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill border border-hairline bg-transparent px-5 text-body font-bold text-ink dark:border-hairline-2";

/**
 * The hairline pill at its row's start: a Desk decision that is not the bar's
 * main one, and a kit's Change pieces. At most one chalk pill per bar;
 * everything else beside it is this. The site writes a literal `target` beside
 * it, since the hit-area check reads each site's class.
 */
export const QUIET_PILL = `${LIST_PILL} self-start`;

/**
A press quieter than a pill, as underlined text: Cancel, Remove draft.
*/
export const QUIET_CANCEL =
  "inline-flex min-h-11 cursor-pointer items-center self-start border-none bg-transparent p-0 text-body font-semibold text-ink underline underline-offset-4";

/**
 * Never the `disabled` attribute: a disabled button drops focus and stops
 * announcing, so the guard against a double submit lives in the handler
 * (`useFormSubmit`) and this only reports the state.
 */
export function SubmitButton({
  label,
  pendingLabel,
  pending,
  ref,
  tone = "action",
  off,
  describedBy,
}: Readonly<{
  /**
  Words, or a `Spoken` measure: R2b's "Set 41–50° and dry".
  */
  label: ReactNode;
  pendingLabel: string;
  pending: boolean;
  /**
   * Which kind of surface it is on (`SUBMIT_TONE`). Omitted, the product
   * flow's `action`.
   */
  tone?: keyof typeof SUBMIT_TONE | undefined;
  /**
  For a form that must focus its submit: the delete sheet, back from Google.
  */
  ref?: Ref<HTMLButtonElement> | undefined;
  /**
   * Off for now, and the id of the sentence that says why: announced and
   * still focusable, as `aria-disabled` is and `disabled` is not. The
   * form's handler is what holds the press (bulk paste at 100 drafts).
   */
  off?: Readonly<{ describedBy: string }> | undefined;
  /**
   * The id of what this press acts on, where the label alone is the same
   * word as another on the page: a removal request's head (#1125).
   */
  describedBy?: string | undefined;
}>): JSX.Element {
  const described = [off?.describedBy, describedBy].filter(
    (id) => id !== undefined,
  );
  return (
    <button
      ref={ref}
      type="submit"
      {...inFlight(pending)}
      aria-disabled={pending || off !== undefined || undefined}
      aria-describedby={
        described.length === 0 ? undefined : described.join(" ")
      }
      className={`target text-body ${SUBMIT_TONE[tone]} ${
        pending ? "cursor-default" : "cursor-pointer"
      }`}
    >
      <PendingLabel
        label={label}
        pendingLabel={pendingLabel}
        pending={pending}
      />
    </button>
  );
}

/**
 * A chosen chip is marked in ink, never in hue — the same rule the tap
 * list follows, and for the same reason: hue means verdict everywhere in
 * this app, and a pink "selected" chip beside a teal bracket is a third
 * accent that means nothing.
 */
const OPTION_CHIP_CLASS = `target relative flex cursor-pointer items-center justify-center rounded-pill border border-hairline px-3 py-2 text-body has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-ground ${CHECKED_INK_HOVER_CLASS} has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink`;

/**
 * A segment of a joined pair or trio (U1's Units and Theme, `V1
 * Screens.dc.html` N; #672, #703 R2-ONB-04): no edge of its own, since the
 * track is the shape, and the chosen one is the ink thumb. Ink, never hue,
 * for the chip's reason above.
 */
const OPTION_SEGMENT_CLASS = `target relative flex flex-1 cursor-pointer items-center justify-center rounded-pill px-3 py-2 text-quiet has-[:checked]:bg-ink has-[:checked]:text-ground ${CHECKED_INK_HOVER_CLASS} has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink`;

const OPTION_CLASS: Readonly<Record<OptionsLayout, string>> = {
  chips: OPTION_CHIP_CLASS,
  "chip-grid": OPTION_CHIP_CLASS,
  segmented: OPTION_SEGMENT_CLASS,
};

/**
 * A row of a `ChoiceList` in its one card (R54·166.2): rows split by
 * hairlines, the chosen one marked by a 2px ink edge drawn inward that
 * follows the card's corners at its ends. The ring and the edge mark the
 * choice, never weight — every label is 400 (166.5).
 */
const OPTION_ROW_CLASS =
  "target flex cursor-pointer items-center gap-3 border-t border-hairline px-4 py-3 text-body font-normal first:rounded-t-card first:border-t-0 last:rounded-b-card has-[:checked]:inset-ring-2 has-[:checked]:inset-ring-ink";

/**
 * A row holding a detail is checked by definition, so its ring is plain;
 * the label inside carries the target and the words' layout.
 */
const OPTION_DETAIL_ROW_CLASS =
  "flex flex-col gap-2 border-t border-hairline px-4 py-3 first:rounded-t-card first:border-t-0 last:rounded-b-card inset-ring-2 inset-ring-ink";
const OPTION_DETAIL_LABEL_CLASS =
  "target flex cursor-pointer items-center gap-3 text-body font-normal";

/**
 * A row with a control beside its label (Design 428): the row's edge and
 * ring as `OPTION_ROW_CLASS` draws them, the label filling all but the
 * control, which keeps its own target.
 */
const OPTION_ASIDE_ROW_CLASS =
  "flex items-center gap-3 border-t border-hairline px-4 first:rounded-t-card first:border-t-0 last:rounded-b-card has-[:checked]:inset-ring-2 has-[:checked]:inset-ring-ink";
const OPTION_ASIDE_LABEL_CLASS =
  "target flex flex-1 cursor-pointer items-center gap-3 py-3 text-body font-normal";

const OPTIONS_LAYOUT: Readonly<Record<OptionsLayout | "rows", string>> = {
  chips: "flex flex-wrap gap-2",
  "chip-grid": "grid grid-cols-3 gap-2",
  // The track: one pill in --tint, its segments 4 inside it and 4 apart.
  segmented: "flex gap-1 rounded-pill bg-tint p-1",
  rows: "flex flex-col rounded-card border border-hairline",
};

type OptionsLayout = "chips" | "chip-grid" | "segmented";

function optionsLayout(layout: OptionsLayout | undefined): string {
  return OPTIONS_LAYOUT[layout ?? "rows"];
}

const CHIP_INPUT_CLASS =
  "absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none opacity-0";

/**
 * What every "pick one of a set" control needs. A type rather than one
 * component, because `ChoiceField` hides its options and `ChoiceList` shows
 * them: only the inputs are shared.
 */
interface ChoosableProps<TOption extends string> {
  name: string;
  options: readonly TOption[];
  optionLabels: Readonly<Record<TOption, string>>;
  field: (name: string) => FieldProps;
  error?: string | undefined;
}

/**
 * The value of `ChoiceField`'s "Not set" option: nothing chosen. Exported
 * so a caller that models "nothing chosen" as `undefined` maps it to the select
 * with the option's own value, not a second copy of it.
 */
export const NO_CHOICE = "";

/**
 * What the empty option says when the caller has no placeholder. Words,
 * not "—": a dash is read as "dash" or as nothing at all, and neither
 * says the field is unanswered. Manual entry's own select already says it.
 */
const NOT_SET = "Not set";

/**
 * The one native `<select>`. It fills its row's height, so all of a
 * `FormField` box is the target.
 *
 * `appearance-none` and a drawn ▾, because Chromium puts its own arrow about
 * 3px inside the select and ignores the padding, so it never lines up with the
 * label. `pr-6` keeps a long label from running under it. The ▾ is
 * `pointer-events-none`, so a click on it opens the select.
 *
 * Takes everything a `<select>` takes but `className`: one look, in one place.
 */
export function Select(
  props: Readonly<Omit<ComponentProps<"select">, "className">>,
): JSX.Element {
  return (
    <span className="relative flex min-h-target w-full self-stretch">
      <select
        {...props}
        className="min-h-target w-full appearance-none border-none bg-transparent pr-6 font-normal"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 flex items-center text-muted"
      >
        ▾
      </span>
    </span>
  );
}

/**
 * A `<select>` over a set the schema already holds.
 *
 * It looks the choice up in `options` rather than casting it: the DOM's value
 * is a plain `string`, and anything not in the set comes back as `""`.
 *
 * The empty option is always there, so "not answered" can be shown; a required
 * field's schema refuses it.
 */
// fallow-ignore-next-line code-duplication -- two controls that share ChoosableProps must destructure the same prop names; what is left after extracting the shared type is the declaration itself, and merging the components would merge a select with a radio group
export function ChoiceField<TOption extends string>({
  name,
  label,
  error,
  field,
  value,
  options,
  optionLabels,
  onChange,
  placeholder = NOT_SET,
  hairlinesBefore,
}: Readonly<
  Omit<ChoosableProps<TOption>, "field"> & {
    /**
    Takes the select's per-instance id — see `FieldOf`.
    */
    field: FieldOf;
    label: string;
    value: TOption | "";
    onChange: (value: TOption | "") => void;
    /**
     * What "nothing chosen" means here, when it means something: Edit's
     * product value, which applies until the runner picks their own
     * (round 43 #94). Otherwise the option reads `NOT_SET`.
     */
    placeholder?: string | undefined;
    /**
     * The options the list is ruled off before: a native `<hr>` in the select,
     * which the platform draws as its separator.
     */
    hairlinesBefore?: readonly TOption[] | undefined;
  }
>): JSX.Element {
  // Per instance, for the reason `TextField` gives (R-165).
  const id = useId();
  return (
    <FormField name={name} id={id} label={label} error={error}>
      <Select
        {...described(field(name, id), id, { hint: undefined, error })}
        id={id}
        value={value}
        onChange={(event) => {
          const picked = options.find(
            (option) => option === event.target.value,
          );
          onChange(picked ?? NO_CHOICE);
        }}
      >
        <option value={NO_CHOICE}>{placeholder}</option>
        {options.map((option) => (
          <Fragment key={option}>
            {hairlinesBefore?.includes(option) ? <hr /> : undefined}
            <option value={option}>{optionLabels[option]}</option>
          </Fragment>
        ))}
      </Select>
    </FormField>
  );
}

/**
 * A yes/no control with its label. The label wraps the input, so the words are
 * part of the hit area; that is why it does not compose `FormField`.
 *
 * A setting that saves the moment it changes is a switch; an option that goes
 * with a submit is a checkbox (R54·166.3). Both are the native input, drawn by
 * `control-switch` or `control-check`, so the keyboard and the form read them
 * as before.
 */
export function ToggleField({
  name,
  label,
  field,
  isOn,
  onChange,
  inputRef,
  isSwitch = false,
  tag,
}: Readonly<{
  name: string;
  /**
  Words, or `Spoken`'s drawn and said halves (#1634 A31).
  */
  label: ReactNode;
  field: (name: string) => FieldProps;
  isOn: boolean;
  onChange: (isOn: boolean) => void;
  /**
  The box itself, for a caller that moves focus to it — Privacy's switch, unlocked.
  */
  inputRef?: Ref<HTMLInputElement> | undefined;
  /**
   * Announced as a switch, on or off, rather than ticked or not (Accessibility
   * Contract rule 05). For a setting that takes effect at once.
   */
  isSwitch?: boolean | undefined;
  /**
   * A switch's `OutcomeTag`, drawn beside it (Design 382): SAVED, or NOT
   * SAVED. Hidden from screen readers, so it never joins the label.
   */
  tag?: JSX.Element | undefined;
}>): JSX.Element {
  const input = (
    <input
      ref={inputRef}
      {...field(name)}
      role={isSwitch ? "switch" : undefined}
      type="checkbox"
      checked={isOn}
      onChange={(event) => {
        onChange(event.target.checked);
      }}
      className={isSwitch ? "control-switch" : "control-check"}
    />
  );
  // A switch's label names its row, so it is 600; a checkbox's is a choice, so
  // 400. Either label is the 44 target.
  return isSwitch ? (
    <label className={SWITCH_ROW_CLASS}>
      {label}
      {/* Pushed right, beside the switch. The switch stays the label's
          last child either way, so a tag arriving never remounts it and
          focus stays put. A flex wrapper, so the Mono has no strut. */}
      {tag === undefined ? undefined : (
        <span className="ml-auto flex">{tag}</span>
      )}
      {input}
    </label>
  ) : (
    <label className={CHECK_ROW_CLASS}>
      {input}
      {label}
    </label>
  );
}

const SWITCH_ROW_CLASS =
  "target flex cursor-pointer items-center justify-between gap-4 text-body font-semibold";

const CHECK_ROW_CLASS =
  "target flex cursor-pointer items-center gap-3 text-body font-normal";

/**
 * One of a handful of choices, all visible at once. A radio group and not a
 * `ChoiceField` when comparing the choices is how a runner picks.
 *
 * A real `<fieldset>` and `<legend>`, because a screen reader announces the
 * question from the legend; a `<div>` under a heading announces unexplained
 * options.
 *
 * `field()`'s `readOnly` is inert on a radio; the double-submit guard is the
 * handler's.
 */
export function ChoiceList<TOption extends string>(
  props: Readonly<
    ChoosableProps<TOption> & {
      legend: ReactNode;
      /**
       * The group's heading already says the legend, so the legend is for
       * assistive technology alone — Settings › Privacy, where "Who sees
       * new runs" is the group's MONO.xs kicker (round 42 #92). The group
       * keeps its accessible name; the words are not printed twice.
       */
      isLegendHeading?: boolean | undefined;
      /**
       * `"question"` when the legend asks something — O1's warm/cold
       * question — so it is set at TYPE.heading over the answers
       * (R55·227). Omitted, the legend is a name, in mono.
       */
      legendStep?: "question" | undefined;
      /**
    One sentence under the group, for what the answer is used for.
    */
      hint?: string | undefined;
      /**
       * A measured value shown beside each option: O1's `+8°` offsets. Inside
       * the label, so it joins the option's accessible name, and said apart
       * from its drawing, since a reader says "+8°" as glyphs.
       */
      optionNotes?:
        | Readonly<Partial<Record<TOption, { shown: string; said: string }>>>
        | undefined;
      /**
       * How each option's words are said, where that differs from how
       * they are drawn: R2b's bands, drawn "41–50°" and said "41 to 50
       * degrees" (round 53 · 162.3). The drawn words are `aria-hidden`,
       * so the option's accessible name is the said one.
       */
      optionSaid?: Readonly<Partial<Record<TOption, string>>> | undefined;
      /**
       * A sentence under each option's label, saying what it means — A3's
       * PRIVATE "Only you." (round 41 #86a). Inside the label for
       * `optionNotes`' reason: it joins the option's accessible name, so
       * the choice is announced with its meaning rather than as a bare word.
       */
      optionHints?: Readonly<Partial<Record<TOption, string>>> | undefined;
      /**
       * Options drawn but not open to a pick — the hour sheet's NOW on
       * TOMORROW (Design 428), kept so the rows do not jump. Each is
       * `aria-disabled`, announced as unavailable and still focusable
       * (rule 07: never `disabled`), its words muted, and a change on it
       * is not passed on.
       */
      optionUnavailable?: readonly TOption[] | undefined;
      /**
       * A control at one option's right, beside its label and outside it,
       * shown whatever is checked — the hour sheet's OTHER TIME select
       * (Design 428). Outside the label so it is its own control, not part
       * of the radio's name. Stacked rows only.
       */
      optionAside?: Readonly<Partial<Record<TOption, ReactNode>>> | undefined;
      /**
       * Something under one option's words that belongs to that choice
       * only, shown while it is the one checked — W1's way-out line under
       * the intimate-image reason (R55·215, R37). It sits inside the
       * chosen row but outside the label, so a link in it is its own
       * control and not part of the radio's name. Stacked rows only.
       */
      optionDetail?: Readonly<Partial<Record<TOption, ReactNode>>> | undefined;
      /**
       * Sets each option's words in `Mono` at this step: SYSTEM / LIGHT /
       * DARK, PRIVATE / SHARED / PUBLIC. The capitals are `Mono`'s CSS, so
       * `optionLabels` stays sentence case and a screen reader says the word
       * rather than spelling it.
       */
      optionStep?: MonoStep | undefined;
      /**
       * The id of a sentence elsewhere on the page that describes one
       * option, or `undefined` for none — A3's audience line, which is
       * about the checked radio only, so it is heard with that one and
       * not with both (a11y judgment audit, 2026-11-04). It joins the
       * group's own hint or message rather than replacing it.
       */
      optionDescribedBy?: ((option: TOption) => string | undefined) | undefined;
      /**
       * How the options sit; omitted, stacked rows. `chips` wraps them, for a
       * long set such as the colour names. `chip-grid` is three columns, where
       * reading order is the scale (the temperature bands). `segmented` joins
       * two or three short choices in one track.
       *
       * A chip is always words, never a swatch: hue means verdict everywhere
       * else in this app.
       */
      layout?: OptionsLayout | undefined;
      /**
       * `""` is "not answered", as a `ChoiceField` spells it. It equals no
       * option, so it needs no conversion to `undefined`.
       */
      value: TOption | "" | undefined;
      onChange: (value: TOption) => void;
      /**
       * Shown as an answer, not asked as a question. Not `disabled`, which
       * rule 07 bans: a reader should still be able to walk it. `readOnly`
       * does nothing to a radio, so each is `aria-disabled`, still focusable,
       * and a change is not passed on.
       */
      readOnly?: boolean | undefined;
    }
  >,
): JSX.Element {
  const {
    name,
    legend,
    hint,
    options,
    optionLabels,
    optionNotes,
    layout,
    value,
    field,
    onChange,
    error,
    readOnly,
  } = props;
  const isChips = layout !== undefined;
  const isClosed = (option: TOption): boolean =>
    readOnly === true || props.optionUnavailable?.includes(option) === true;
  return (
    <FieldGroup
      name={name}
      legend={legend}
      isLegendHeading={props.isLegendHeading === true}
      isQuestion={props.legendStep === "question"}
      hint={hint}
      error={error}
    >
      <div className={optionsLayout(layout)}>
        {options.map((option) => (
          <OptionRow
            key={option}
            layout={layout}
            detail={value === option ? props.optionDetail?.[option] : undefined}
            aside={props.optionAside?.[option]}
          >
            <input
              {...described(
                alsoDescribedBy(field(name), props.optionDescribedBy?.(option)),
                name,
                // The hint is the fieldset's (see `FieldGroup`).
                { hint: undefined, error },
              )}
              type="radio"
              value={option}
              checked={value === option}
              aria-disabled={isClosed(option) || undefined}
              onChange={() => {
                if (!isClosed(option)) onChange(option);
              }}
              // The control fills the chip. Not `sr-only`, which clips it to a
              // 1px corner, so a pointer aimed at the chip lands on the
              // label's text and not the radio.
              className={isChips ? CHIP_INPUT_CLASS : "control-radio"}
            />
            <OptionLabel
              label={optionLabels[option]}
              said={props.optionSaid?.[option]}
              hint={props.optionHints?.[option]}
              step={props.optionStep}
              isMuted={props.optionUnavailable?.includes(option) === true}
            />
            <OptionNote note={optionNotes?.[option]} />
          </OptionRow>
        ))}
      </div>
    </FieldGroup>
  );
}

/**
 * One option: its label, the whole row; or, with a control beside it
 * (Design 428), a row holding the label and the control; or, while the
 * option holds a detail (R55·215), a box holding the label and the detail
 * under it, the chosen ring on the box so the detail reads as part of the
 * choice. The label keeps the target and pointer in each.
 */
function OptionRow({
  layout,
  detail,
  aside,
  children,
}: Readonly<{
  layout: OptionsLayout | undefined;
  detail: ReactNode;
  aside: ReactNode;
  children: ReactNode;
}>): JSX.Element {
  if (layout !== undefined) {
    return <label className={OPTION_CLASS[layout]}>{children}</label>;
  }
  if (aside !== undefined) {
    return (
      <div data-part="option-with-aside" className={OPTION_ASIDE_ROW_CLASS}>
        <label className={OPTION_ASIDE_LABEL_CLASS}>{children}</label>
        <div className="flex">{aside}</div>
      </div>
    );
  }
  if (detail === undefined) {
    return <label className={OPTION_ROW_CLASS}>{children}</label>;
  }
  return (
    <div data-part="option-with-detail" className={OPTION_DETAIL_ROW_CLASS}>
      <label className={OPTION_DETAIL_LABEL_CLASS}>{children}</label>
      <div className="pl-8">{detail}</div>
    </div>
  );
}

function OptionLabel({
  label,
  said,
  hint,
  step,
  isMuted,
}: Readonly<{
  label: string;
  said: string | undefined;
  hint: string | undefined;
  step: MonoStep | undefined;
  /**
  An option not open to a pick: its words in the muted ink.
  */
  isMuted: boolean;
}>): JSX.Element {
  const text =
    said === undefined ? label : <Spoken shown={label} said={said} />;
  // `font-normal`: MONO is regular here whatever weight is around it.
  const words =
    step === undefined ? (
      text
    ) : (
      <Mono step={step} className="font-normal">
        {text}
      </Mono>
    );
  const shown = isMuted ? <span className="text-muted">{words}</span> : words;
  if (hint === undefined) return <>{shown}</>;
  return (
    <span className="flex flex-col gap-1">
      {shown}
      <span className="text-small font-normal text-muted">{hint}</span>
    </span>
  );
}

function OptionNote({
  note,
}: Readonly<{ note: { shown: string; said: string } | undefined }>) {
  return note === undefined ? undefined : (
    <Mono step="md" className="ml-auto tabular-nums text-quiet">
      <Spoken {...note} />
    </Mono>
  );
}

/**
 * A form's last two parts: its failure band, then its submit, wired to
 * the same `useFormSubmit` state. One place, so the band never drifts from
 * the button it sits above.
 */
export function FormEnd({
  form,
  label,
  pendingLabel,
  tone,
}: Readonly<{
  form: Pick<FormShell, "failure" | "retry" | "retryRef" | "pending">;
  label: string;
  pendingLabel: string;
  tone?: keyof typeof SUBMIT_TONE | undefined;
}>): JSX.Element {
  return (
    <>
      <FormFailureBand
        failure={form.failure}
        onRetry={form.retry}
        retryRef={form.retryRef}
      />
      <SubmitButton
        tone={tone}
        label={label}
        pendingLabel={pendingLabel}
        pending={form.pending}
      />
    </>
  );
}
