import { useEffect, useState } from "react";
import type { JSX, ReactNode } from "react";

import {
  ControlFailureBand,
  FormStatus,
  inFlight,
  INK_PILL,
  PendingLabel,
  SECONDARY_PILL,
} from "./form";
import { Sheet } from "./Sheet";
import { useControlAction } from "./use-control-action";
import type { ControlAction } from "./use-control-action";

/**
 * What a confirm says, shared by `ConfirmLink`, `OpenConfirm` and
 * `ConfirmSheet`.
 */
interface ConfirmContent {
  heading: string;
  body: ReactNode;
  verb: string;
  pendingVerb: string;
  /**
  Which confirm this is, for a caller that has several ("confirm-retire").
  */
  state?: string | undefined;
}

/**
 * A text link that opens a `ConfirmSheet`. The sheet and its action exist only
 * while it is open, so the action is always about this link's subject and the
 * screen gains a status region only then (rule 08).
 */
/**
 * How loud the link is: `quiet`, a small grey link at a screen's foot;
 * `owner`, an owner's own delete, never as quiet as a stranger's report link;
 * `sheet`, a text action under a sheet's buttons.
 */
const CONFIRM_LINK_TONE: Readonly<Record<"quiet" | "owner" | "sheet", string>> =
  {
    quiet:
      "cursor-pointer self-start border-none bg-transparent p-0 py-3 text-small text-label underline underline-offset-4",
    owner:
      "cursor-pointer self-start border-none bg-transparent p-0 py-3 text-body font-semibold text-cold-text underline underline-offset-4",
    sheet:
      "cursor-pointer self-center border-none bg-transparent p-0 text-body text-quiet underline underline-offset-4",
  };

export function ConfirmLink({
  label,
  kicker,
  act,
  tone = "quiet",
  ...content
}: Readonly<
  ConfirmContent & {
    label: string;
    tone?: keyof typeof CONFIRM_LINK_TONE;
    /**
    What is still true if it fails — "Not deleted".
    */
    kicker: string;
    /**
    The action. It resolves once there is nothing left to show here.
    */
    act: () => Promise<unknown>;
  }
>): JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`target ${CONFIRM_LINK_TONE[tone]}`}
        onClick={() => {
          setIsOpen(true);
        }}
      >
        {label}
      </button>
      {isOpen ? (
        <OpenConfirm
          {...content}
          kicker={kicker}
          act={act}
          onClose={() => {
            setIsOpen(false);
          }}
        />
      ) : undefined}
    </>
  );
}

function OpenConfirm({
  kicker,
  act,
  onClose,
  ...sheet
}: Readonly<
  ConfirmContent & {
    kicker: string;
    act: () => Promise<unknown>;
    onClose: () => void;
  }
>): JSX.Element {
  const action = useControlAction({
    action: async () => {
      await act();
      onClose();
    },
    kicker,
  });
  return (
    <>
      <FormStatus>{action.status}</FormStatus>
      <ConfirmSheet open action={action} onClose={onClose} {...sheet} />
    </>
  );
}

/**
 * A destructive action's confirm. The question is the heading, the cost is the
 * body, and focus lands on **Keep it**.
 *
 * No red and no pink: destruction isn't an alarm, and pink is the log verb. A
 * failure shows in the band under the verb with the sheet left open, so Try
 * again is right there.
 */
export function ConfirmSheet({
  open,
  heading,
  body,
  verb,
  pendingVerb,
  action,
  onClose,
  state,
}: Readonly<
  ConfirmContent & {
    open: boolean;
    action: ControlAction<[]>;
    onClose: () => void;
  }
>): JSX.Element {
  // Held in state, which the button's ref callback sets: the effect below
  // runs again once the button is in state, and focuses it then.
  const [keep, setKeep] = useState<HTMLButtonElement | undefined>();

  useEffect(() => {
    if (open && keep !== undefined) keep.focus();
  }, [open, keep]);

  return (
    <Sheet open={open} onClose={onClose} label={heading}>
      <div data-part="sheet" data-state={state} className="flex flex-col gap-4">
        {/* The heading is the sheet's own (R55·173). */}
        <p className="m-0 text-body text-quiet">{body}</p>
        <button
          type="button"
          data-part="primary-action"
          {...inFlight(action.pending)}
          onClick={() => {
            void action.run();
          }}
          className={`target ${INK_PILL}`}
        >
          <PendingLabel
            label={verb}
            pendingLabel={pendingVerb}
            pending={action.pending}
          />
        </button>
        <ControlFailureBand
          failure={action.failure}
          onRetry={action.retry}
          retryRef={action.retryRef}
        />
        <button
          type="button"
          ref={(node) => {
            setKeep(node ?? undefined);
          }}
          onClick={onClose}
          className={`target ${SECONDARY_PILL}`}
        >
          {/* Refused, nothing here can be kept or retried, so the way out is
              Close. */}
          {action.failure?.isRefused === true ? "Close" : "Keep it"}
        </button>
      </div>
    </Sheet>
  );
}
