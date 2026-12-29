import { useState } from "react";
import type { JSX, ReactNode } from "react";

import { takedownRequestSchema } from "../../../../lib/contracts/takedown";
import { TURNSTILE_ACTIONS } from "../../../../lib/turnstile-actions";
import {
  FieldMessage,
  FormElement,
  TextField,
  ToggleField,
  useFormSubmit,
  useIdempotencyKey,
  useTurnstileToken,
  Spoken,
  dotted,
} from "../../../../ui";
import {
  SignedOutPanel,
  SignedOutReceipt,
} from "../../../../ui/SignedOutPanel";
import { TurnstileFormEnd } from "../../../../ui/TurnstileFormEnd";
import type { TakedownRequestResult } from "../takedown-requests";
import { ElsewhereHelp } from "../../components/ElsewhereHelp";

/**
 * The statement the requester confirms: the Act's good-faith statement,
 * in the first person, in round 35 #58e's words (design 136).
 */
export const ATTESTATION =
  "I believe in good faith this image was shared without consent, and I'm the person in it or acting for them.";

const LABELS = {
  email: "Email",
  signature: "Full name",
  location: "Link to the image",
  isAttested: "Statement",
} as const;

interface Draft {
  email: string;
  signature: string;
  location: string;
  posterUsername: string;
  description: string;
  isAttested: boolean;
}

const BLANK: Omit<Draft, "location"> = {
  email: "",
  signature: "",
  posterUsername: "",
  description: "",
  isAttested: false,
};

type Request = (input: {
  data: {
    email: string;
    signature: string;
    location: string;
    posterUsername?: string | undefined;
    description: string;
    isAttested: true;
    idempotencyKey: string;
    turnstileToken?: string | undefined;
  };
}) => Promise<TakedownRequestResult>;

/**
 * `/takedown` (D-117): how to ask for an intimate image shared without
 * consent to come down, for anyone, with or without an account. The board's
 * grey words are hints, since a field never carries a placeholder.
 */
export function TakedownRequest({
  siteKey,
  request,
  location = "",
}: Readonly<{
  siteKey: string | undefined;
  request: Request;
  /**
  The link to start with, from the URL: a public kit's Report this kit.
  */
  location?: string | undefined;
}>): JSX.Element {
  const [draft, setDraft] = useState({ ...BLANK, location });
  const { email, signature, posterUsername, isAttested } = draft;
  const { idempotencyKey, rotate } = useIdempotencyKey();
  const edit =
    <Key extends keyof Draft>(key: Key) =>
    (value: Draft[Key]) => {
      setDraft((before) => ({ ...before, [key]: value }));
      // A changed request is another one. Under the first one's key a
      // corrected link was answered with "We have your request", and the
      // wrong link kept, when the first answer was lost (#2288).
      rotate();
    };
  const [outcome, setOutcome] = useState<TakedownRequestResult>();
  // A token works once: each request takes it, and the widget answers again.
  const turnstile = useTurnstileToken();
  // The dots are drawn, commas said, here and in the error summary.
  const labels = {
    ...LABELS,
    posterUsername: dotted("Their dialed.run username", "optional"),
    description: dotted("What it shows", "optional"),
  };
  const form = useFormSubmit({
    schema: takedownRequestSchema(),
    successMessage: "Request sent.",
    labels,
    action: (values) =>
      request({ data: { ...values, turnstileToken: turnstile.take() } }),
    onSuccess: setOutcome,
  });
  if (outcome?.status === "received") return <Receipt email={email} />;
  const plainField = (
    key: "location" | "posterUsername" | "description",
    label: ReactNode,
    hint: string,
  ) => (
    <TextField
      name={key}
      label={label}
      hint={hint}
      value={draft[key]}
      onChange={edit(key)}
      field={form.field}
      error={form.fieldErrors[key]}
    />
  );
  const submit = () => {
    // An empty username is no username (round 37 #59g), so the schema
    // reads it as absent rather than as a handle too short to be one.
    void form.submit({
      ...draft,
      posterUsername: posterUsername.trim() === "" ? undefined : posterUsername,
      idempotencyKey,
    });
  };

  return (
    <SignedOutPanel heading="Ask us to remove an image">
      <FormElement form={form} dataPart="form" onSubmit={submit}>
        <p className="m-0 text-body">
          For an intimate image of you, or someone you act for, shared without
          consent. If you link to a photo or kit on dialed.run, we can hide it
          while we look. We decide within 48 hours.
        </p>
        <TextField
          name="email"
          label={LABELS.email}
          hint="Where we'll write back."
          type="email"
          autoComplete="email"
          value={email}
          onChange={edit("email")}
          field={form.field}
          error={form.fieldErrors.email}
        />
        <TextField
          name="signature"
          label={LABELS.signature}
          hint="Typed as your signature."
          autoComplete="name"
          value={signature}
          onChange={edit("signature")}
          field={form.field}
          error={form.fieldErrors.signature}
        />
        {/* Plain text, not `url`: the hint invites words, and a phone's
              URL keyboard has no space bar to type them with. */}
        {plainField(
          "location",
          LABELS.location,
          "A dialed.run link, or say where it is.",
        )}
        {plainField(
          "posterUsername",
          <Spoken {...labels.posterUsername} />,
          "If you know who posted it.",
        )}
        {plainField(
          "description",
          <Spoken {...labels.description} />,
          "A sentence or two is enough.",
        )}
        {/* A checkbox with an error is not `ToggleField`'s job, so its
              sentence goes under it, as O3's tap-list does with a group's. */}
        <div className="flex flex-col gap-2">
          <ToggleField
            name="isAttested"
            label={ATTESTATION}
            field={form.field}
            isOn={isAttested}
            onChange={edit("isAttested")}
          />
          <FieldMessage name="isAttested" error={form.fieldErrors.isAttested} />
        </div>
        <TurnstileFormEnd
          form={form}
          refusal={outcome}
          onRetryRefusal={submit}
          siteKey={siteKey}
          action={TURNSTILE_ACTIONS.takedown}
          turnstile={turnstile}
          label="Send the request"
          pendingLabel="Sending the request"
        />
      </FormElement>
    </SignedOutPanel>
  );
}

/**
The receipt: what happens next, the same for every request.
*/
function Receipt({ email }: Readonly<{ email: string }>): JSX.Element {
  return (
    <SignedOutReceipt kicker="Request sent" title="We have your request">
      <p className="m-0 text-body">
        A person will look at it and decide within 48 hours. We&apos;ve emailed
        a receipt to <strong>{email}</strong>, and we&apos;ll email you the
        outcome.
      </p>
      <ElsewhereHelp />
    </SignedOutReceipt>
  );
}
