import { Link } from "@tanstack/react-router";
import type { JSX, ReactNode } from "react";

import {
  ControlFailureBand,
  FailureBand,
  FormStatus,
  inFlight,
  INK_PILL,
  Mono,
  PendingLabel,
  SECONDARY_PILL,
  useControlAction,
} from "../../../ui";
import type { ControlAction, ControlFailure } from "../../../ui";

/**
 * One class list for each pill, shared by the buttons (`ActionPill`) and the links
 * (`LogInOrOpen`).
 */
const PRIMARY_CLASS = `target ${INK_PILL} no-underline`;
const SECONDARY_CLASS = `target ${SECONDARY_PILL} no-underline`;

/**
 * Log out's `ControlAction`. "Still logged in" is the one thing a failed log out
 * leaves true, whatever the page's primary action is.
 */
export function useLogOutAction(
  logOut: () => Promise<unknown>,
): ControlAction<[]> {
  return useControlAction<[]>({ action: logOut, kicker: "Still logged in" });
}

type ActionCardProps = Readonly<{
  primary: ControlAction<[]>;
  primaryLabel: string;
  primaryPendingLabel: string;
  logOut: ControlAction<[]>;
  refusal?: ControlFailure | undefined;
  children: ReactNode;
}>;

/**
 * "Keep your account?"'s card (`Leaving`): one status region for both actions, and
 * a failure band for each.
 *
 * `refusal` is the primary action answered for good: its band has no Try again and
 * its button leaves, because pressing it again can only say the same. Log out
 * stays.
 */
export function ActionCard({
  primary,
  primaryLabel,
  primaryPendingLabel,
  logOut,
  refusal,
  children,
}: ActionCardProps): JSX.Element {
  const refused =
    refusal === undefined ? "" : `${refusal.kicker}. ${refusal.message}`;
  return (
    <div data-part="landing" data-state="ask" className="flex flex-col gap-6">
      <FormStatus>{primary.status || logOut.status || refused}</FormStatus>
      {children}
      {refusal === undefined ? undefined : (
        <FailureBand
          kicker={refusal.kicker}
          message={refusal.message}
          state="refused"
        />
      )}
      <ControlFailureBand
        failure={primary.failure}
        onRetry={primary.retry}
        retryRef={primary.retryRef}
      />
      <ControlFailureBand
        failure={logOut.failure}
        onRetry={logOut.retry}
        retryRef={logOut.retryRef}
      />
      <div className="flex flex-wrap items-center gap-4">
        {refusal === undefined ? (
          <ActionPill
            action={primary}
            label={primaryLabel}
            pendingLabel={primaryPendingLabel}
          />
        ) : undefined}
        <ActionPill
          action={logOut}
          label="Log out"
          pendingLabel="Logging out"
          isSecondary
        />
      </div>
    </div>
  );
}

/**
 * An action's ink pill or, `isSecondary`, its outline pill. Shared as a button, not
 * as a class list, so the class list stays in the file that uses it, where the
 * 44px target scan can read it.
 */
export function ActionPill({
  action,
  label,
  pendingLabel,
  isSecondary = false,
}: Readonly<{
  action: ControlAction<[]>;
  label: string;
  pendingLabel: string;
  isSecondary?: boolean;
}>): JSX.Element {
  return (
    <button
      type="button"
      {...inFlight(action.pending)}
      className={isSecondary ? SECONDARY_CLASS : PRIMARY_CLASS}
      onClick={() => {
        void action.run();
      }}
    >
      <PendingLabel
        label={label}
        pendingLabel={pendingLabel}
        pending={action.pending}
      />
    </button>
  );
}

export function LogInOrOpen(): JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Link to="/auth/login" className={PRIMARY_CLASS}>
        Log in
      </Link>
      <Link to="/" className={SECONDARY_CLASS}>
        Open dialed.run
      </Link>
    </div>
  );
}

/**
 * The bar's right side on a page a logged-in runner sees in the signed-out
 * frame (Keep your account?, Accept the terms): "Signed in", without the
 * handle (R57·259b), in place of Log in and Request access (R58·267).
 */
export function SignedInMark(): JSX.Element {
  return (
    <span data-part="signed-in">
      <Mono step="xs" className="text-muted">
        Logged in
      </Mono>
    </span>
  );
}
