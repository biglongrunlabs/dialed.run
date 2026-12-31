import { useEffect, useState } from "react";
import type { JSX } from "react";

import type { ConfirmTrigger } from "../../../../lib/auth-signal";
import type { ViewerZone } from "../../../../lib/dates";
import { Sheet } from "../../../../ui";
import type { ConfirmGate } from "../../../../ui";
import type { ResendAnswer } from "../verification";
import { PillButton, ResendLink } from "./ResendLink";

/**
 * The lead names only the one control that was refused. `share` is A3's: the
 * "Confirm your email" in its private line, or a press on SHARED or PUBLIC
 * while the address is unconfirmed.
 */
const WAITS_FOR: Readonly<Record<ConfirmTrigger, string>> = {
  useful: "Marking runs Useful needs a confirmed email.",
  report: "Reporting needs a confirmed email.",
  correct: "Sending a correction needs a confirmed email.",
  follow: "Following runners needs a confirmed email.",
  "email-change": "Confirm this address before you change it.",
  share: "Sharing needs a confirmed email. This run will be saved as private.",
};

type Resend = (input: { data: { email: string } }) => Promise<ResendAnswer>;

/**
What the sheet reads about the runner once a refusal opens it.
*/
interface OwnAddress {
  readonly email: string;
  readonly viewer: ViewerZone;
}

/**
 * "Confirm your email first" (D-113): what any control opens when the server
 * refuses it for want of a confirmed address, through `confirmEmailOnRefusal`
 * below. **Not now** has focus: the runner did not ask for a sheet, so the way
 * out is where they land. Until the address arrives, or if it can't be read, the
 * body is the lead alone.
 */
export function ConfirmEmailSheet({
  open,
  onClose,
  address,
  resend,
  trigger,
}: Readonly<{
  open: boolean;
  onClose: () => void;
  /**
   * The runner's address and clock, once read; undefined while it is
   * on its way, or if the read failed, and then there is no Resend link.
   */
  address: OwnAddress | undefined;
  resend: Resend;
  trigger?: ConfirmTrigger | undefined;
}>): JSX.Element {
  // State rather than a ref, so the effect re-runs once the button exists
  // (`ui/ConfirmSheet`'s Keep it, for the same reason). This effect runs
  // after `Sheet`'s `showModal`, a child's effect, which would otherwise
  // move focus to the first button.
  const [notNow, setNotNow] = useState<HTMLButtonElement | undefined>();
  useEffect(() => {
    if (open && notNow !== undefined) notNow.focus();
  }, [open, notNow]);
  const lead = trigger && WAITS_FOR[trigger];
  const leadAlone =
    lead === undefined ? undefined : <p className="m-0 text-body">{lead}</p>;

  return (
    <Sheet open={open} onClose={onClose} label="Confirm your email first">
      <div data-part="confirm-email-sheet" className="flex flex-col gap-4">
        {address === undefined ? (
          leadAlone
        ) : (
          <>
            {leadAlone}
            <p className="m-0 text-body">
              We sent a link to <strong>{address.email}</strong>.
            </p>
            <ResendLink
              email={address.email}
              resend={resend}
              viewer={address.viewer}
              look="pill"
            />
          </>
        )}
        <PillButton
          label="Not now"
          onClick={onClose}
          buttonRef={(node) => {
            setNotNow(node ?? undefined);
          }}
        />
      </div>
    </Sheet>
  );
}

/**
 * The sheet as the root opens it. Nothing at the root has the runner's address,
 * so it is asked for on the first opening and kept: an email change needs a
 * confirmed address, and this sheet opens only for want of one.
 *
 * A failed read leaves the address line off and the sheet still says what waits
 * (law 5: the read is secondary). The next opening asks again.
 */
export function ConfirmEmailOnRefusal({
  open,
  onClose,
  trigger,
  ownAccount,
  resend,
}: Readonly<{
  open: boolean;
  onClose: () => void;
  trigger: ConfirmTrigger | undefined;
  ownAccount: () => Promise<OwnAddress>;
  resend: Resend;
}>): JSX.Element {
  const [account, setAccount] = useState<OwnAddress | undefined>();
  useEffect(() => {
    if (!open || account !== undefined) return;
    async function askForAddress(): Promise<void> {
      try {
        setAccount(await ownAccount());
      } catch {
        // No address line, as said above.
      }
    }
    void askForAddress();
  }, [open, account, ownAccount]);
  return (
    <ConfirmEmailSheet
      open={open}
      onClose={onClose}
      address={account}
      resend={resend}
      trigger={trigger}
    />
  );
}

/**
 * The gate the root hands `ui/unconfirmed-refusal`, because `ui/` may not
 * import this module's components. It asks nothing about whether the runner is
 * confirmed: the server decides that on every press.
 */
export function confirmEmailOnRefusal(
  ownAccount: () => Promise<OwnAddress>,
  resend: Resend,
): ConfirmGate {
  return {
    sheet: ({ open, trigger }, onClose) => (
      <ConfirmEmailOnRefusal
        open={open}
        onClose={onClose}
        trigger={trigger}
        ownAccount={ownAccount}
        resend={resend}
      />
    ),
  };
}
