import { Link } from "@tanstack/react-router";
import { useId } from "react";
import type { JSX } from "react";

import { GUIDES_REBUILT_WITHIN } from "../../../lib/contracts/profile";
import type { CountInTotalsPress, CountInTotalsState } from "../inputs";
import { SavedSwitchRow } from "./saved-switch";

/**
 * Settings › Privacy's "Count my runs in anonymous totals" (D-108 D).
 *
 * - Totals count a broad climate zone derived from where a run was
 *   (D-120), so neither line says "where you ran".
 * - Off also leaves a runner's shared runs out of the in-app Same
 *   conditions block (`feed/consensus/consensus.ts`), at once, while the
 *   block still works for them, so both lines say so.
 */
export const TOTALS_LABEL = "Count my runs in anonymous totals";
export const TOTALS_ON =
  "Shared and private runs add their weather, month, kit and verdict to the guides and reports. Shared runs also count in Same conditions, which other runners see. Never your name, notes, photos, the day or time you ran, or anywhere more precise than a broad climate zone.";
export const TOTALS_OFF = `Off. Your runs leave the guides at the next rebuild, ${GUIDES_REBUILT_WITHIN}. They leave Same conditions now, and it still works for you. Reports already published stay as they are.`;

/**
 * An unconfirmed runner's lines. Totals count confirmed accounts only
 * (D-108 C), so ON leads with that condition and OFF has nothing leaving.
 * They may still turn totals off, with no confirm sheet.
 */
export const TOTALS_ON_UNCONFIRMED =
  "Once you confirm your email, your runs add their weather, month, kit and verdict to the guides and reports, and shared runs count in Same conditions. Never your name, notes, photos, the day or time you ran, or anywhere more precise than a broad climate zone.";
export const TOTALS_OFF_UNCONFIRMED =
  "Off. Your runs won't count, even after you confirm your email.";

type TotalsSwitchProps = Readonly<{
  initial: boolean;
  /**
  The switch's revision as loaded.
  */
  initialRevision: number;
  /**
  Whether the runner's address is confirmed, which picks the lines.
  */
  isVerified: boolean;
  save: (input: { data: CountInTotalsPress }) => Promise<CountInTotalsState>;
  onSaved?: ((isCounted: boolean) => void) | undefined;
  /**
  Re-reads the page after a press the switch had moved on from.
  */
  onStale?: (() => void) | undefined;
  /**
  The screen's one status region, when the screen has one (`SwitchStatus`).
  */
  onAnnounce?: ((status: string) => void) | undefined;
}>;

/**
 * The switch, its sub-line and the guides link. The sub-line follows the
 * saved state, so it never says something the server has not agreed to.
 *
 * `onSaved` tells a caller that shows the setting elsewhere, A3's private
 * line, what it now is.
 */
export function TotalsSwitch(props: TotalsSwitchProps): JSX.Element {
  const hintId = useId();
  return (
    <div data-part="totals-optout" className="flex flex-col gap-2">
      <SavedSwitchRow
        name="countInTotals"
        label={TOTALS_LABEL}
        initial={props.initial}
        initialRevision={props.initialRevision}
        describedBy={hintId}
        save={(countInTotals, seenRevision) =>
          props.save({ data: { countInTotals, seenRevision } })
        }
        onSaved={props.onSaved}
        onStale={props.onStale}
        onAnnounce={props.onAnnounce}
      >
        {(isOn) => (
          <p id={hintId} className="m-0 text-small text-muted">
            {totalsLine(isOn, props.isVerified)}
          </p>
        )}
      </SavedSwitchRow>
      <Link
        to="/how-it-works"
        hash="totals"
        className="target self-start text-small text-ink underline underline-offset-4"
      >
        How the guides are made
      </Link>
    </div>
  );
}

function totalsLine(isOn: boolean, isVerified: boolean): string {
  if (isVerified) return isOn ? TOTALS_ON : TOTALS_OFF;
  return isOn ? TOTALS_ON_UNCONFIRMED : TOTALS_OFF_UNCONFIRMED;
}
