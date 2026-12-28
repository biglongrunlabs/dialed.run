import { createContext, useContext, useState } from "react";
import type { JSX, ReactNode } from "react";

import type { ConfirmTrigger } from "../lib/auth-signal";

/**
 * A write refused for want of a confirmed address, answered (D-113).
 *
 * The server is the authority (`verifiedUserId`): a page's own answer is as
 * old as its loader, and a runner who confirmed in another tab must not be
 * told to confirm. So a gated control is never disabled or hidden, and the
 * refusal opens "Confirm your email first" with no failure band.
 *
 * Provided once, at the root, for every form and control hook under it. With
 * no provider, the refusal shows as the failure `classifyFailure` names.
 */
const UnconfirmedRefusal = createContext<
  ((trigger: ConfirmTrigger | undefined) => void) | undefined
>(undefined);

/**
 * The sheet the answer opens, as a render function, because it belongs
 * to `modules/account` (the address is its) and `ui/` may not import a
 * module: the root composes it (`account`'s `confirmEmailOnRefusal`).
 * `trigger` names the control that was refused, so the sheet can lead
 * with its sentence (round 27 #17).
 */
export interface ConfirmGate {
  readonly sheet: (
    state: Readonly<{ open: boolean; trigger: ConfirmTrigger | undefined }>,
    onClose: () => void,
  ) => ReactNode;
}

interface SheetState {
  readonly open: boolean;
  readonly trigger: ConfirmTrigger | undefined;
}

/**
 * Nothing renders until the first refusal, so a page nobody is refused on
 * carries no dialog and asks the server for nothing. After that the sheet
 * stays mounted, and shutting it keeps the trigger, so its sentence does not
 * change as it closes.
 */
export function UnconfirmedRefusalAnswer({
  gate,
  children,
}: Readonly<{ gate: ConfirmGate; children: ReactNode }>): JSX.Element {
  const [state, setState] = useState<SheetState | undefined>();
  // Not memoised, for `TermsRefusalAnswer`'s reason: the root re-renders
  // only as the route changes.
  const ask = (trigger: ConfirmTrigger | undefined) => {
    setState({ open: true, trigger });
  };
  return (
    <UnconfirmedRefusal.Provider value={ask}>
      {children}
      {state === undefined
        ? undefined
        : gate.sheet(state, () => {
            setState({ open: false, trigger: state.trigger });
          })}
    </UnconfirmedRefusal.Provider>
  );
}

export function useUnconfirmedRefusal():
  ((trigger: ConfirmTrigger | undefined) => void) | undefined {
  return useContext(UnconfirmedRefusal);
}
