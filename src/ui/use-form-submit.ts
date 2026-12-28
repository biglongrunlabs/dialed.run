import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { z } from "zod";

import {
  isAuthRequired,
  isTermsRefusal,
  isUnconfirmedRefusal,
} from "../lib/auth-signal";
import type { ConfirmTrigger } from "../lib/auth-signal";
import type { CarriedForm } from "../lib/carried-form";
import { controlRefusalMessage } from "../lib/control-refusal";
import { isModuleLoadFailure } from "../lib/import-failure";
import { COUNT_MAX, listUpTo, textUpTo } from "../lib/sized";
import {
  WIRE_ISSUES_MAX,
  WIRE_MESSAGE_MAX,
  WIRE_PATH_DEPTH_MAX,
  WIRE_PATH_KEY_MAX,
} from "../lib/wire-error";
import { DURATION } from "./motion";
import { useSessionLapse } from "./session-lapse";
import type { AnswerSessionLapse } from "./session-lapse";
import { useTermsRefusal } from "./terms-refusal";
import type { AnswerTermsRefusal } from "./terms-refusal";
import { useUnconfirmedRefusal } from "./unconfirmed-refusal";

/**
 * The submit half of the Forms & failure contract (docs/product.md): one live
 * region, one sentence per outcome, announce-then-move, errors clear on input.
 *
 * `action` returns its result and throws on failure, because our server
 * functions reject bad input rather than returning a result union.
 *
 * Field issues are read by shape, never with `instanceof ZodError`: a server
 * refusal arrives as a plain `Error` carrying `issues` (`lib/field-refusal`).
 */

/**
Field name -> the one sentence to show under it.
*/
export type FieldErrors = Record<string, string>;

export interface FormFailure {
  kind:
    | "network"
    | "load"
    | "server"
    | "session"
    | "terms"
    | "unconfirmed"
    | "refused";
  message: string;
  /**
   * Whether the screen's status region is saying this failure now, as
   * `useFormSubmit` holds it: its band's words are then hidden from a
   * reader (#1123), and come back on the first input, which clears the
   * sentence (R-179).
   */
  isHeard?: boolean | undefined;
}

/**
 * What `field(name)` returns — spread onto a control. Named so components
 * can accept it without restating five attribute types.
 */
export interface FieldProps {
  name: string;
  readOnly: boolean;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
  onInput: () => void;
}

/**
 * The id of the sentence a failing control shows. One function, so
 * `aria-describedby` and the element it names cannot drift apart.
 */
export function messageIdFor(controlId: string): string {
  return `${controlId}-message`;
}

/**
 * The id of the hint under a control, shared for `messageIdFor`'s reason.
 */
export function hintIdFor(controlId: string): string {
  return `${controlId}-hint`;
}

/**
 * What a labelled control's `aria-describedby` names: its hint, or its
 * message once the field fails, then the ids in `also` without repeats.
 *
 * Takes the same `hint` and `error` the shell is given, because those decide
 * what is drawn: a pointer at a missing element describes nothing and fails
 * axe.
 */
export function describedByFor(
  controlId: string,
  sentences: Readonly<{
    hint?: ReactNode;
    error?: string | undefined;
  }>,
  also = "",
): string | undefined {
  const own = ownSentenceId(controlId, sentences);
  const rest = also.split(" ").filter((id) => id !== "" && id !== own);
  const ids = own === undefined ? rest : [own, ...rest];
  return ids.length === 0 ? undefined : ids.join(" ");
}

/**
The id of the one sentence `FieldShell` is showing under a control.
*/
function ownSentenceId(
  controlId: string,
  sentences: Readonly<{
    hint?: ReactNode;
    error?: string | undefined;
  }>,
): string | undefined {
  if (sentences.error !== undefined) return messageIdFor(controlId);
  if (sentences.hint !== undefined) return hintIdFor(controlId);
  return undefined;
}

/**
 * `useFormSubmit`'s `field`, as a control with a per-instance id takes it
 * (`TextField`, `ChoiceField`). The control passes its id — not its `name`
 * on a field repeated on every row of a list (R-165) — so the description
 * points at this row's message and not the first row's.
 */
export type FieldOf = (name: string, id: string) => FieldProps;

/**
 * A field's name in the error summary: words, or a name drawn one way and
 * said another, rendered with `Spoken` (#1634 A31: "Distance (mi)" drawn,
 * "Distance in miles" said).
 */
type SummaryLabel = string | Readonly<{ shown: string; said: string }>;

export interface SummaryRow {
  name: string;
  label: SummaryLabel;
  message: string;
}

/**
First issue per field. A field shows one message, never a stack.
*/
function toFieldErrors(issues: readonly FieldIssue[]): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of issues) {
    const key = issue.path.join(".");
    if (key !== "" && out[key] === undefined) out[key] = issue.message;
  }
  return out;
}

/**
 * A refusal's field errors, kept only for fields the form draws: named in
 * `labels`, or with a control by that name. Any other (a tab open across a
 * deploy that added a field) the runner cannot fix, so it goes to the band.
 *
 * Both checks, because VerdictForm labels tags, which have no control by that
 * name, and HandleForm passes `{}` but draws `username`. With no `labels`
 * every issue is kept: DeleteAccount's reauth group is drawn only once its
 * error exists.
 */
function drawnFieldErrors(
  issues: readonly FieldIssue[] | undefined,
  form: HTMLFormElement | null,
  labels: Readonly<Record<string, SummaryLabel>> | undefined,
): FieldErrors {
  const named = toFieldErrors(issues ?? []);
  return labels === undefined
    ? named
    : Object.fromEntries(
        Object.entries(named).filter(
          ([name]) =>
            Object.hasOwn(labels, name) ||
            form?.querySelector(`[name="${CSS.escape(name)}"]`) !== null,
        ),
      );
}

/**
 * The shape of a zod issue, parsed rather than cast: a server refusal arrives
 * as a plain `Error`, not a `ZodError`, and nothing guarantees its issues have
 * this shape.
 */
const pathSegmentSchema = z.union([
  textUpTo(WIRE_PATH_KEY_MAX),
  z.number().lte(COUNT_MAX),
  z.symbol(),
]);
const fieldIssueSchema = z.object({
  path: listUpTo(pathSegmentSchema, WIRE_PATH_DEPTH_MAX),
  message: textUpTo(WIRE_MESSAGE_MAX),
});
type FieldIssue = z.infer<typeof fieldIssueSchema>;
const issueListSchema = listUpTo(fieldIssueSchema, WIRE_ISSUES_MAX);
const errorWithIssuesSchema = z.object({ issues: issueListSchema });

function zodIssuesOf(error: unknown): readonly FieldIssue[] | undefined {
  const parsed = errorWithIssuesSchema.safeParse(error);
  return parsed.success ? parsed.data.issues : undefined;
}

/**
The one sentence for a dropped connection, said from two branches below.
*/
const DROPPED: FormFailure = {
  kind: "network",
  message: "Your connection dropped.",
};

/**
 * What the user is told, in their terms — never the upstream message.
 *
 * Copy rules (§6): one sentence, under ten words, sentence case, no
 * "please", no "error", no exclamation.
 */
/**
 * Exported because a *non-form* action needs the same classification.
 * "Mark all read" is not a form and has no schema, but a D1 failure there
 * should read exactly as it does under a submit button — a second
 * hand-written sentence would be the drift `docs/product.md` §Forms &
 * failure exists to stop, one layer down.
 */
export function classifyFailure(error: unknown): FormFailure {
  // Session is decided by a code, not by the message text. The reference
  // matched /401|403|session|unauthenticated/ against a string, which
  // stops working the day an upstream reworded something and does so
  // silently — and this is the one branch with real consequences, since
  // the contract routes an expired session to sign-in carrying the pending
  // payload rather than leaving the user on a dead form.
  if (isAuthRequired(error)) {
    return { kind: "session", message: "You were logged out." };
  }
  // Behind on the terms (ACC-6), also by its code. Not a failure: where a
  // root provides `ui/terms-refusal`'s answer, the form and control hooks
  // open the terms prompt instead of showing this (decision D-96), and the
  // sentence is the server's own, for anywhere that shows a cause line.
  if (isTermsRefusal(error)) {
    return { kind: "terms", message: "Accept the current terms first." };
  }
  // An address not confirmed yet (design 133, D-113), by its code too, and
  // not a failure either: under the root's `ui/unconfirmed-refusal` answer
  // the hooks open "Confirm your email first" instead of showing this.
  if (isUnconfirmedRefusal(error)) {
    return { kind: "unconfirmed", message: "Confirm your email first." };
  }
  // A refusal in the server's own words (`lib/control-refusal`): the
  // sentence is the cause line, by its code like the three above.
  const refusal = controlRefusalMessage(error);
  if (refusal !== undefined) return { kind: "refused", message: refusal };
  // Offline is a dropped connection whatever was thrown, a failed import
  // included: the reload "load" asks for would fail the same way.
  if (!navigator.onLine) return DROPPED;
  // A script that failed to load is a TypeError too, so it is read first: a
  // reload fixes it.
  if (isModuleLoadFailure(error)) {
    return { kind: "load", message: "The app needs a reload." };
  }
  // `fetch` rejects with a TypeError in this page, never serialized, so
  // `instanceof` is safe here as it is not for a server's rejection.
  if (error instanceof TypeError) return DROPPED;
  return {
    kind: "server",
    message: "We had a problem on our end. Nothing changed.",
  };
}

/**
 * Hands a refusal that is not a failure to the root's answer. `true` when it
 * was answered, and the hook then shows nothing of its own. Shared, so the form
 * and control hooks cannot answer one differently. `isSave`: a save was
 * refused, so D-102's line warns that what was typed was lost.
 */
export function didAnswerRefusal(
  kind: FormFailure["kind"],
  answers: Readonly<{
    terms: AnswerTermsRefusal | undefined;
    unconfirmed: ((trigger: ConfirmTrigger | undefined) => void) | undefined;
    /**
    A carrying form's lapsed session (Au7); a control never carries.
    */
    session?: (() => void) | undefined;
  }>,
  trigger: ConfirmTrigger | undefined,
  isSave: boolean,
): boolean {
  if (kind === "terms" && answers.terms !== undefined) {
    answers.terms(isSave);
    return true;
  }
  if (kind === "unconfirmed" && answers.unconfirmed !== undefined) {
    answers.unconfirmed(trigger);
    return true;
  }
  if (kind === "session" && answers.session !== undefined) {
    answers.session();
    return true;
  }
  return false;
}

/**
 * A form's answer to its lapsed session: the root's, under the form's own
 * noun — or none, when the form carries nothing or no root answers, and
 * the lapse is the band.
 */
function carryAway(
  answer: AnswerSessionLapse | undefined,
  carry: CarriedForm | undefined,
): (() => void) | undefined {
  if (answer === undefined || carry === undefined) return undefined;
  return () => {
    answer(carry);
  };
}

/**
 * Announce, then move (§1). An `onSuccess` that navigates unmounts the status
 * region; without this wait the success sentence is set and destroyed in one
 * commit, and no screen reader reads it (R-44).
 */
function announced(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, DURATION.instant);
  });
}

export interface UseFormSubmitOptions<TSchema extends z.ZodType, TResult> {
  /**
   * The pre-check. A rule the server function also holds comes from the same
   * schema, never a copy: the contract's "one schema, run twice" is why a
   * client pre-check is allowed at all.
   */
  schema: TSchema;
  action: (values: z.output<TSchema>) => Promise<TResult>;
  /**
   * Runs after the success is announced, with the form still pending. One
   * that navigates **returns the navigation's promise**, so the button
   * keeps working until the page has gone (#1254); a `void navigate(…)`
   * brings it to rest under a page that is leaving.
   */
  onSuccess?: (data: TResult) => void | Promise<void>;
  /**
   * The live-region sentence on success, e.g. "Run logged.", or one read
   * from what the action answered, for a sentence that counts what it did.
   */
  successMessage: string | ((data: TResult) => string);
  /**
  Field name -> human label, for the summary rows: words, or drawn and
  said halves (`SummaryLabel`).
  */
  labels?: Readonly<Record<string, SummaryLabel>>;
  /**
   * An answer that is neither a success nor a failure: the server declined for
   * a reason the screen answers itself. No success sentence, no `onSuccess`
   * and no band; the form stays as it was, ready to send again.
   */
  refusal?: {
    matches: (result: TResult) => boolean;
    answer: (result: TResult) => void;
    /**
     * What the status region says for it, where the screen answers with a
     * band of its own (the handle's rename cap, R60): the form's one
     * region (rule 08) says the band too. Nothing, without it.
     */
    said?: ((result: TResult) => string | undefined) | undefined;
  };
  /**
   * Which control this form is, should the server refuse it for want of a
   * confirmed address (design 133): the sentence "Confirm your email
   * first" leads with. The refusal opens the sheet whether or not this is
   * given; without it the sheet shows the address alone.
   */
  confirmTrigger?: ConfirmTrigger | undefined;
  /**
   * What is already wrong when the form opens: Edit on a piece whose stored
   * link was denied since it was saved (round 43 #93). Shown at once, and
   * the field takes focus, as a failed submit's one error would; it clears
   * on input like any other.
   */
  initialErrors?: FieldErrors | undefined;
  /**
   * The noun Au7's notice names this form by, should its save be refused
   * because the session lapsed: the root then sends the runner to log-in
   * (`ui/session-lapse`) instead of showing the band. Without it, the
   * lapse is the band.
   */
  carry?: CarriedForm | undefined;
}

/**
 * The root's answers to the two refusals that are not failures — behind on
 * the terms, and an address not confirmed yet — read together, because the
 * form and control hooks both hand the pair to `didAnswerRefusal`.
 */
export function useRefusalAnswers() {
  return { terms: useTermsRefusal(), unconfirmed: useUnconfirmedRefusal() };
}

/**
 * A form's field errors, and the per-field props that show and clear them.
 * `isPending` makes every control read-only while a submit is in flight.
 */
function useFieldErrors(isPending: boolean, initial: FieldErrors) {
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>(initial);

  /**
  Clears one field's error, on input, without re-validating while typing.
  `markField` also calls it when a form's own check passes.
  */
  // Equivalent, same constant-array case as the others. A block pair
  // rather than `next-line`, because the mutant's line begins with `}` and
  // a `next-line` directive does not attach to one.
  // Stryker disable ArrayDeclaration
  const clearField = useCallback((name: string) => {
    setFieldErrors((previous) => {
      return previous[name] === undefined
        ? previous
        : Object.fromEntries(
            Object.entries(previous).filter(([key]) => key !== name),
          );
    });
  }, []);
  // Stryker restore ArrayDeclaration

  /**
  Spread onto the control: invalid state, description, and readOnly.
  */
  const field = useCallback(
    (name: string, id: string = name): FieldProps => ({
      name,
      readOnly: isPending,
      "aria-invalid": fieldErrors[name] === undefined ? undefined : true,
      "aria-describedby":
        fieldErrors[name] === undefined ? undefined : messageIdFor(id),
      onInput: () => {
        clearField(name);
      },
    }),
    [isPending, fieldErrors, clearField],
  );

  /**
   * One field's sentence, from a check the form runs itself, such as a link
   * on blur. A check that passes clears it.
   */
  function markField(name: string, message: string | undefined) {
    if (message === undefined) clearField(name);
    else setFieldErrors((previous) => ({ ...previous, [name]: message }));
  }

  return { fieldErrors, setFieldErrors, field, markField };
}

/**
 * The form's one status sentence. A failure's goes on the runner's next input
 * inside the form, silently (R-179), so a reader in browse mode does not meet
 * one error several times. The field's message and the summary stay, and so
 * does a success or an `announce`d sentence. Any input whose path runs through
 * the form counts, so a control not wired through `field()` clears it too.
 *
 * **Heard on `window`, not on the form.** Browsers run microtasks between
 * listeners, so a state update from a listener on the form re-renders before
 * React's own handler, higher up, has read the keystroke: the controlled input
 * is put back and the typing is lost. happy-dom does not show this.
 */
function useStatus(formRef: RefObject<HTMLFormElement | null>) {
  const [status, setStatus] = useState("");
  const [failureSaid, setFailureSaid] = useState<string | undefined>();
  const isSayingFailure = status === failureSaid;

  useEffect(() => {
    if (!isSayingFailure) return;
    const clear = (event: Event) => {
      const path = event.composedPath();
      if (path.some((target) => Object.is(target, formRef.current))) {
        setStatus("");
      }
    };
    globalThis.addEventListener("input", clear);
    return () => {
      globalThis.removeEventListener("input", clear);
    };
  }, [isSayingFailure, formRef]);

  return { status, setStatus, setFailureSaid, isSayingFailure };
}

/**
 * The failure as its band draws it: heard while the status region says it
 * (#1123). Field by field: a failure is a plain object today, and a spread
 * would drop the `message` of one that is ever an Error.
 */
function heardAs(
  failure: FormFailure | undefined,
  isHeard: boolean,
): FormFailure | undefined {
  return failure === undefined
    ? undefined
    : { kind: failure.kind, message: failure.message, isHeard };
}

export function useFormSubmit<TSchema extends z.ZodType, TResult>({
  schema,
  action,
  onSuccess,
  successMessage,
  labels,
  refusal,
  confirmTrigger,
  initialErrors = {},
  carry,
}: UseFormSubmitOptions<TSchema, TResult>) {
  const [pending, setPending] = useState(false);
  const { fieldErrors, setFieldErrors, field, markField } = useFieldErrors(
    pending,
    initialErrors,
  );
  const [failure, setFailure] = useState<FormFailure | undefined>();
  const formRef = useRef<HTMLFormElement>(null);
  const { status, setStatus, setFailureSaid, isSayingFailure } =
    useStatus(formRef);
  const summaryRef = useRef<HTMLDivElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const lastValues = useRef<unknown>(undefined);
  const { terms: answerTermsRefusal, unconfirmed: answerUnconfirmed } =
    useRefusalAnswers();
  const answerLapse = useSessionLapse();

  // Equivalent: `formRef.current` is null only before the form has mounted,
  // when nothing can call this; and the replacement for `[]` is a constant
  // array, just as stable.
  // Stryker disable OptionalChaining,ArrayDeclaration
  const focusField = useCallback((name: string) => {
    formRef.current
      ?.querySelector<HTMLElement>(`[name="${CSS.escape(name)}"]`)
      ?.focus();
  }, []);
  // Stryker restore OptionalChaining,ArrayDeclaration

  // A form that opens with an error lands on it, once (round 43 #93).
  const openedOn = Object.keys(initialErrors)[0];
  useEffect(() => {
    if (openedOn !== undefined) focusField(openedOn);
  }, [openedOn, focusField]);

  /**
  Announce, then move. Never move without announcing.
  */
  const land = useCallback(
    (errors: FieldErrors) => {
      // No `setFailure(undefined)`: `submit`, the only caller, already did it.
      const names = Object.keys(errors);
      setFieldErrors(errors);
      const sentence =
        names.length === 1
          ? "Nothing saved. One field needs a fix."
          : `Nothing saved. ${String(names.length)} fields need a fix.`;
      setStatus(sentence);
      setFailureSaid(sentence);
      // One error focuses its field; two or more focus the summary, which
      // is the only thing that lists them all.
      const only = names.length === 1 ? names[0] : undefined;
      // Equivalent while every pre-check issue names a field: `only` is then
      // undefined only for two or more errors, which is when the summary is
      // drawn and its ref set. The dependency array is `focusField`'s case.
      // Stryker disable OptionalChaining,ArrayDeclaration
      globalThis.setTimeout(() => {
        if (only === undefined) summaryRef.current?.focus();
        else focusField(only);
      }, DURATION.instant);
    },
    [focusField, setStatus, setFailureSaid],
  );
  // Stryker restore OptionalChaining,ArrayDeclaration

  const submit = useCallback(
    async (values: unknown) => {
      // Double-submit dies here, not on a `disabled` attribute — a disabled
      // button drops focus and stops announcing (§5).
      if (inFlight.current) return;
      inFlight.current = true;
      lastValues.current = values;
      setFailure(undefined);
      setStatus("");

      // Courtesy pre-check, on submit only. The server check always runs;
      // this saves a round trip and is not a live critic.
      const pre = schema.safeParse(values);
      if (!pre.success) {
        inFlight.current = false;
        land(toFieldErrors(pre.error.issues));
        return;
      }

      setPending(true);
      try {
        const result = await action(pre.data);
        if (refusal?.matches(result) === true) {
          refusal.answer(result);
          // The status was emptied when the submit began.
          setStatus(refusal.said?.(result) ?? "");
          return;
        }
        setFieldErrors({});
        setStatus(
          typeof successMessage === "string"
            ? successMessage
            : successMessage(result),
        );
        // Announce, then move (`announced`). Still pending, with the guard
        // held, until `onSuccess` settles, so a form that navigates away
        // unmounts with its button still working.
        await announced();
        await onSuccess?.(result);
      } catch (error: unknown) {
        // No field to mark: the error carries no issues, or none that names
        // a field the form draws. `land` would announce "0 fields need a fix".
        const named = drawnFieldErrors(
          zodIssuesOf(error),
          formRef.current,
          labels,
        );
        if (Object.keys(named).length === 0) {
          const classified = classifyFailure(error);
          setFieldErrors({});
          // A stale tab behind on the terms (D-96), or an address not
          // confirmed yet (D-113): the root's answer, with nothing
          // announced and no band. The form stays as it was, ready to send
          // again. A form's refused call is always a save (D-102). A
          // carrying form's lapsed session goes to log-in (Au7).
          const answers = {
            terms: answerTermsRefusal,
            unconfirmed: answerUnconfirmed,
            session: carryAway(answerLapse, carry),
          };
          if (
            didAnswerRefusal(classified.kind, answers, confirmTrigger, true)
          ) {
            return;
          }
          setFailure(classified);
          const sentence = `Nothing saved. ${classified.message}`;
          setStatus(sentence);
          setFailureSaid(sentence);
          globalThis.setTimeout(() => {
            retryRef.current?.focus();
          }, DURATION.instant);
        } else {
          land(named);
        }
      } finally {
        setPending(false);
        inFlight.current = false;
      }
    },
    // Equivalent: stryker's replacement dependency array is a constant, so
    // the callback is exactly as stable as this list makes it.
    // Stryker disable next-line ArrayDeclaration
    [
      schema,
      action,
      onSuccess,
      successMessage,
      land,
      refusal,
      setStatus,
      setFailureSaid,
      answerTermsRefusal,
      answerUnconfirmed,
      confirmTrigger,
      answerLapse,
      carry,
    ],
  );

  const heardFailure = heardAs(failure, isSayingFailure);

  const summaryRows: SummaryRow[] = Object.entries(fieldErrors).map(
    ([name, message]) => ({ name, label: labels?.[name] ?? name, message }),
  );

  return {
    formRef,
    submit,
    /**
     * Puts a sentence in the screen's status region. Accessibility Contract
     * rule 08 allows one `role="status"` per screen, and `FormStatus` is it,
     * so anything else on the screen borrows this one: with two regions, one
     * announcement is lost. `submit` clears it on entry.
     */
    announce: setStatus,
    pending,
    fieldErrors,
    failure: heardFailure,
    status,
    summaryRows,
    summaryRef,
    retryRef,
    field,
    markField,
    focusField,
    retry: () => {
      // Equivalent: the failure band that calls this only renders after a
      // submit recorded its values. The guard narrows `unknown`.
      // Stryker disable next-line ConditionalExpression
      if (lastValues.current !== undefined) void submit(lastValues.current);
    },
  };
}

/**
 * The part of `useFormSubmit`'s result a form *shell* renders: the status
 * region, error summary, failure band and submit button. Read off the hook, so
 * a member that changes type cannot drift from a hand-written copy.
 */
export type FormShell = Pick<
  ReturnType<typeof useFormSubmit>,
  | "formRef"
  | "pending"
  | "failure"
  | "status"
  | "summaryRows"
  | "summaryRef"
  | "retryRef"
  | "focusField"
  | "retry"
>;
