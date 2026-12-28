import { useEffect, useId, useState } from "react";
import type { JSX, ReactNode } from "react";

import {
  CURRENT_PASSWORD_WRONG,
  DELETION_GRACE_S,
  DELETION_NEEDS_GOOGLE,
  currentPasswordLimited,
  accountDeletionInput,
  accountDeletionSchema,
} from "../../../../lib/contracts";
import { proseDayLabel, viewerClockLabel } from "../../../../lib/dates";
import type { ViewerZone } from "../../../../lib/dates";
import { nowSeconds } from "../../../../lib/now";
import {
  FieldMessage,
  FormFailureBand,
  FormStatus,
  Mono,
  SECONDARY_PILL,
  Sheet,
  SubmitButton,
  useFormSubmit,
  useIdempotencyKey,
} from "../../../../ui";
import { PasswordField } from "../../../../ui/PasswordField";
import type { DeletionResult } from "../deletion";

interface DeleteAccountSeams {
  hasPassword: boolean;
  request: (input: {
    data: { currentPassword?: string | undefined; idempotencyKey: string };
  }) => Promise<DeletionResult>;
  /**
  "Continue with Google", for an account with no password (route-wired).
  */
  reauth: ReactNode;
  /**
  Where a scheduled deletion goes: signed out, to its date.
  */
  onScheduled: (purgeAfter: number) => Promise<void>;
  /**
   * The runner's clock: the deletion day and the limit's time are said on
   * their home zone (R-96 (3); round 46, 107b).
   */
  viewer: ViewerZone;
}

/**
 * U1's "Delete account" row, and the sheet that asks once more, with the current
 * password or a fresh Google sign-in.
 */
export function DeleteAccount({
  hasPassword,
  request,
  reauth,
  isReturningFromGoogle,
  onScheduled,
  viewer,
}: Readonly<
  DeleteAccountSeams & {
    /**
    Back from that sign-in: the sheet opens again, ready to confirm.
    */
    isReturningFromGoogle: boolean;
  }
>): JSX.Element {
  const [isOpen, setIsOpen] = useState(isReturningFromGoogle);
  // Back from Google focuses a different button (round 40 C1) — but only
  // the first time: closed and opened again from the row, it is the
  // ordinary confirm.
  const [hasClosed, setHasClosed] = useState(false);
  const titleId = useId();
  const sentenceId = useId();
  return (
    <section
      data-part="delete-account"
      className="flex flex-col border-t-2 border-ink pt-3"
    >
      {/* LEAVE, in the settings groups' heading style under the 2px rule,
          so headings reach it as they reach LOG-IN (R57·257, #675). */}
      <h2 className="m-0 text-muted">
        <Mono step="xs">Leave</Mono>
      </h2>
      {/* The button lies over the row and holds no text: with the sentence
          inside it, its visible text would be more than its name (WCAG
          2.5.3). The row's words are aria-hidden, so they are heard once,
          through the button. */}
      <div className="relative flex items-center justify-between gap-3 py-3">
        <button
          type="button"
          aria-labelledby={titleId}
          aria-describedby={sentenceId}
          onClick={() => {
            setIsOpen(true);
          }}
          className="target absolute inset-0 cursor-pointer border-none bg-transparent p-0"
        />
        <span aria-hidden="true" className="flex flex-col gap-1">
          <span id={titleId} className="text-body font-semibold">
            Delete account
          </span>
          <span id={sentenceId} className="text-small text-muted">
            Deleted after 7 days. Log in before then to keep it.
          </span>
        </span>
        <span
          aria-hidden="true"
          className="shrink-0 text-body font-bold text-cold-text"
        >
          Delete
        </span>
      </div>
      {isOpen ? (
        <DeleteSheet
          hasPassword={hasPassword}
          request={request}
          reauth={reauth}
          onScheduled={onScheduled}
          viewer={viewer}
          isReturningFromGoogle={isReturningFromGoogle && !hasClosed}
          onClose={() => {
            setIsOpen(false);
            setHasClosed(true);
          }}
        />
      ) : undefined}
    </section>
  );
}

/**
 * A refusal the server gave, shaped as a field's issue so `useFormSubmit` lands it
 * on the field and says "Nothing saved": nothing was scheduled.
 */
class Refused extends Error {
  readonly issues: readonly { path: string[]; message: string }[];
  constructor(field: string, message: string) {
    super(message);
    this.issues = [{ path: [field], message }];
  }
}

/**
 * The "field" of an account with no password: the group holding "Continue with
 * Google". Named, so a refusal focuses it.
 */
const REAUTH = "reauth";

function DeleteSheet({
  hasPassword,
  request,
  reauth,
  onScheduled,
  isReturningFromGoogle,
  onClose,
  viewer,
}: Readonly<
  DeleteAccountSeams & {
    isReturningFromGoogle: boolean;
    onClose: () => void;
  }
>): JSX.Element {
  const [currentPassword, setCurrentPassword] = useState("");
  // The press's key (law 8b, #1409): minted as the sheet opens and resent
  // by every retry of it, so a late copy after Keep schedules nothing.
  const { idempotencyKey } = useIdempotencyKey();
  const [keep, setKeep] = useState<HTMLButtonElement | undefined>();
  const [confirm, setConfirm] = useState<HTMLButtonElement | undefined>();
  // On the home zone, as every other place that names this day does
  // (`deletion.ts`' `deletionDay`): the sheet and the email must not name
  // different days.
  const day = proseDayLabel(nowSeconds() + DELETION_GRACE_S, viewer.homeZone);
  const form = useFormSubmit({
    carry: "settings",
    // An account with no password sends none; the field is asked for
    // only of one that has one.
    schema: hasPassword ? accountDeletionSchema() : accountDeletionInput(),
    action: async (values) => {
      const result = await request({ data: { ...values, idempotencyKey } });
      if (result.status === "wrong-password") {
        throw new Refused("currentPassword", CURRENT_PASSWORD_WRONG);
      }
      if (result.status === "password-limited") {
        const clock = viewerClockLabel(result.until, viewer);
        throw new Refused("currentPassword", currentPasswordLimited(clock));
      }
      if (result.status === "reauth") {
        throw new Refused(REAUTH, DELETION_NEEDS_GOOGLE);
      }
      return result;
    },
    successMessage: "Deletion scheduled.",
    onSuccess: async (result) => {
      await onScheduled(result.purgeAfter);
    },
  });

  // "Keep it" is focused, as every destructive confirm's safe answer is.
  // Except back from Google: the runner returned to finish, so focus is on
  // Delete my account, and nothing is sent until they press it.
  useEffect(() => {
    (isReturningFromGoogle ? confirm : keep)?.focus();
  }, [confirm, keep, isReturningFromGoogle]);

  return (
    <Sheet open onClose={onClose} label="Delete your account?">
      <form
        method="post"
        ref={form.formRef}
        noValidate
        data-part="sheet"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void form.submit(hasPassword ? { currentPassword } : {});
        }}
      >
        <FormStatus>{form.status}</FormStatus>
        <p className="m-0 text-body text-quiet">
          Your runs, closet, kits, verdicts and photos will be deleted in 7
          days. Shared runs leave the feed now. Log in before {day} to keep
          everything.
        </p>
        {hasPassword ? (
          <PasswordField
            name="currentPassword"
            label="Current password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={setCurrentPassword}
            field={form.field}
            error={form.fieldErrors.currentPassword}
          />
        ) : undefined}
        {form.fieldErrors[REAUTH] === undefined ? undefined : (
          // A group, not a control: `tabIndex` lets the refusal's focus
          // land on it, with its message and the Google button inside.
          <fieldset
            name={REAUTH}
            tabIndex={-1}
            data-state="reauth"
            aria-describedby={`${REAUTH}-message`}
            className="m-0 flex flex-col gap-3 border-0 p-0"
          >
            <FieldMessage name={REAUTH} error={form.fieldErrors[REAUTH]} />
            {reauth}
          </fieldset>
        )}
        <FormFailureBand
          failure={form.failure}
          onRetry={form.retry}
          retryRef={form.retryRef}
        />
        <SubmitButton
          label="Delete my account"
          pendingLabel="Deleting"
          pending={form.pending}
          tone="ink"
          ref={(node) => {
            setConfirm(node ?? undefined);
          }}
        />
        <button
          type="button"
          ref={(node) => {
            setKeep(node ?? undefined);
          }}
          onClick={onClose}
          className={`target ${SECONDARY_PILL}`}
        >
          Keep it
        </button>
      </form>
    </Sheet>
  );
}
