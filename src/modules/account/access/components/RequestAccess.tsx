import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { JSX } from "react";

import {
  ACCESS_CONFIRM_HOURS,
  ACCESS_NOTE_COUNT_FROM,
  ACCESS_NOTE_MAX,
  regionCopy,
} from "../../../../lib/contracts/access";
import { requestAccessSchema } from "../../../../lib/contracts";
import { TURNSTILE_ACTIONS } from "../../../../lib/turnstile-actions";
import {
  FormElement,
  Icon,
  Mono,
  TextField,
  useFormSubmit,
  useIdempotencyKey,
  useTurnstileToken,
  dotted,
  Spoken,
} from "../../../../ui";
import type { FieldProps } from "../../../../ui";
import {
  SignedOutPanel,
  SignedOutReceipt,
} from "../../../../ui/SignedOutPanel";
import { TurnstileFormEnd } from "../../../../ui/TurnstileFormEnd";
import type { AccessRequestResult } from "../access";

/**
The board's inline link: ink, bold, underlined — never pink.
*/
const INLINE_LINK_CLASS = "font-bold text-ink underline underline-offset-4";

/**
 * Au5's receipt, shown once the ask's confirm link is opened (`AccessConfirm`):
 * the same for a new, a repeated and a registered address, so it reveals nothing.
 * From a blocked state there is no "Create an account", which would be refused.
 */
export function OnTheList({
  email,
  isFromBlockedRegion,
}: Readonly<{ email: string; isFromBlockedRegion: boolean }>): JSX.Element {
  if (isFromBlockedRegion) {
    return (
      <SignedOutReceipt kicker="On the list" title="You're on the list">
        <p className="m-0 text-body">{regionCopy().waitlist}</p>
      </SignedOutReceipt>
    );
  }
  return (
    <SignedOutReceipt kicker="On the list" title="You're on the list">
      <p className="m-0 text-body">
        When there&apos;s room, we&apos;ll email a code to{" "}
        <strong>{email}</strong>. There&apos;s nothing else to do until then.
      </p>
      <p className="m-0 pt-4 text-body text-quiet">
        Have a code after all?{" "}
        <Link
          data-target="inline"
          to="/auth/signup"
          className={INLINE_LINK_CLASS}
        >
          Create an account
        </Link>
      </p>
    </SignedOutReceipt>
  );
}

/**
 * What the form answers once it is sent (owner, 2026-11-21): the ask
 * waits on the link sent to the address, and counts once it is opened.
 * The same for every address, so it reveals nothing. Au4's frame, with
 * R62·357's two sentences.
 */
function CheckYourEmail({ email }: Readonly<{ email: string }>): JSX.Element {
  return (
    <SignedOutPanel heading="Check your email">
      <div data-part="check-email" className="flex flex-col gap-5">
        <p className="m-0 text-lead">
          We sent a link to <strong>{email}</strong>. Open it to hold your place
          on the list. The link expires in {ACCESS_CONFIRM_HOURS} hours.
        </p>
      </div>
    </SignedOutPanel>
  );
}

function BackToSignUp(): JSX.Element {
  return (
    <Link
      to="/auth/signup"
      className="target inline-flex items-center gap-1 self-start font-semibold text-quiet no-underline"
    >
      <Icon name="back" size={20} />
      Create an account
    </Link>
  );
}

export const NOTE_COUNTER_ID = "note-counter";

function counted(length: number): string {
  return `${String(length)} / ${String(ACCESS_NOTE_MAX)}`;
}

/**
 * What a change of the note's length announces (round 29 #8): only the
 * moment it reaches 120 and the moment it passes 140, so a screen reader
 * does not hear every keystroke. Crossing, not landing: a paste that jumps
 * past either mark says so too, and typing on beyond it says nothing.
 */
export function noteAnnouncement(
  before: number,
  after: number,
): string | undefined {
  const isReaching =
    before < ACCESS_NOTE_COUNT_FROM && after >= ACCESS_NOTE_COUNT_FROM;
  const isPassing = before <= ACCESS_NOTE_MAX && after > ACCESS_NOTE_MAX;
  return isReaching || isPassing ? counted(after) : undefined;
}

/**
 * The note's counter, shown near the limit with no warning hue: getting near isn't
 * a failure. Not a live region: the field's `aria-describedby` names it, and the
 * form's one status region says it (`noteAnnouncement`).
 */
export function NoteCounter({
  length,
}: Readonly<{ length: number }>): JSX.Element | undefined {
  if (length < ACCESS_NOTE_COUNT_FROM) return undefined;
  const tone =
    length > ACCESS_NOTE_MAX ? "font-semibold text-ink" : "text-muted";
  return (
    <span id={NOTE_COUNTER_ID} className="self-end">
      <Mono step="xs" className={tone}>
        {counted(length)}
      </Mono>
    </span>
  );
}

/**
 * The note's field props, its description naming the counter while the
 * counter shows — after the field's own message, when it has one.
 */
export function withCounter(props: FieldProps, length: number): FieldProps {
  if (length < ACCESS_NOTE_COUNT_FROM) return props;
  const described = props["aria-describedby"];
  return {
    ...props,
    "aria-describedby":
      described === undefined
        ? NOTE_COUNTER_ID
        : `${described} ${NOTE_COUNTER_ID}`,
  };
}

/**
 * Au5 · Request access. One key for the mount (law 8b): a retry after a lost
 * answer keeps one ask and sends one link. The form is gone once it is sent, so
 * the key never rotates.
 */
export function RequestAccess({
  siteKey,
  request,
}: Readonly<{
  siteKey: string | undefined;
  request: (input: {
    data: {
      email: string;
      note: string;
      idempotencyKey: string;
      turnstileToken?: string | undefined;
    };
  }) => Promise<AccessRequestResult>;
}>): JSX.Element {
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  // A token works once: each request takes it, and the widget answers again.
  const turnstile = useTurnstileToken();
  const { idempotencyKey } = useIdempotencyKey();
  const [outcome, setOutcome] = useState<AccessRequestResult>();
  // The note field's words, on the field and in the error summary.
  const noteField = dotted("Note", "optional");
  const form = useFormSubmit({
    schema: requestAccessSchema(),
    action: (values) =>
      request({
        data: { ...values, idempotencyKey, turnstileToken: turnstile.take() },
      }),
    successMessage: "Request sent.",
    labels: { email: "Email", note: noteField },
    onSuccess: setOutcome,
  });

  if (outcome?.status === "sent") return <CheckYourEmail email={email} />;
  return (
    <SignedOutPanel heading="Request access" notice={<BackToSignUp />}>
      <FormElement
        form={form}
        dataPart="form"
        onSubmit={() => {
          void form.submit({ email, note });
        }}
      >
        <p className="m-0 text-body">
          We&apos;re letting runners in a few at a time. Leave your email and
          we&apos;ll send a code when there&apos;s room.
        </p>
        <TextField
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
          field={form.field}
          error={form.fieldErrors.email}
        />
        <div className="flex flex-col gap-2">
          <TextField
            name="note"
            label={<Spoken {...noteField} />}
            hint="Where you run, or who sent you. One line."
            value={note}
            onChange={(next) => {
              const said = noteAnnouncement(note.length, next.length);
              if (said !== undefined) form.announce(said);
              setNote(next);
            }}
            field={(name, id) => withCounter(form.field(name, id), note.length)}
            error={form.fieldErrors.note}
          />
          <NoteCounter length={note.length} />
        </div>
        <TurnstileFormEnd
          form={form}
          refusal={outcome}
          onRetryRefusal={() => {
            void form.submit({ email, note });
          }}
          siteKey={siteKey}
          action={TURNSTILE_ACTIONS.requestAccess}
          turnstile={turnstile}
          label="Send request"
          pendingLabel="Sending"
        />
      </FormElement>
    </SignedOutPanel>
  );
}
