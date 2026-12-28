import { useId, useRef, useState } from "react";
import type { JSX } from "react";

import { THEME_CHOICES } from "../lib/contracts";
import type { ThemeChoice } from "../lib/contracts";
import { applyTheme } from "../lib/browser/theme";
import { ChoiceList, FailureBand } from "./form";
import { useLoadedState } from "./loaded-state";
import type { FieldProps } from "./use-form-submit";

/**
 * Settings' Theme row. A change puts the theme on the page and the device at
 * once, then saves, with no Save button. So a failed save is about the account
 * alone: the device keeps the choice, and Try again sends it again.
 *
 * Saves run one after another, so a quick System → Dark → Light ends with
 * Light stored: two requests in flight could land in either order.
 */
export const THEME_LABELS: Readonly<Record<ThemeChoice, string>> = {
  system: "System",
  light: "Light",
  dark: "Dark",
};

/**
The row's title and the group's name: one word, written once.
*/
const THEME_LEGEND = "Theme";

export const THEME_SAVE_KICKER = "Couldn't save.";
export const THEME_SAVE_MESSAGE = "This device will keep it.";

type SaveTheme = (input: { data: { theme: ThemeChoice } }) => Promise<unknown>;

/**
 * The one chain every save joins, and whether the latest one failed. Only the
 * latest save's failure is shown. Saves are told apart by a token, not by
 * their theme: in Dark, Light, Dark the first Dark's failure is not the
 * third's.
 */
function useThemeSave(save: SaveTheme): {
  failed: boolean;
  store: (theme: ThemeChoice) => void;
} {
  const [failed, setFailed] = useState(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef<object | undefined>(undefined);
  const store = (theme: ThemeChoice): void => {
    const attempt = {};
    latest.current = attempt;
    setFailed(false);
    const previous = chain.current;
    chain.current = (async () => {
      await previous;
      try {
        await save({ data: { theme } });
      } catch {
        if (latest.current === attempt) setFailed(true);
      }
    })();
  };
  return { failed, store };
}

/**
 * `field()`'s `onInput` clears a form's stale error as a person types. A
 * choice that saves at once has no form and no stale error to clear.
 */
function ignoreInput(): void {
  // Nothing to clear: the band is the save's, and the next save decides it.
}

export function ThemeSwitch({
  initial,
  save,
}: Readonly<{
  /**
  The account's choice, as the settings page loaded it.
  */
  initial: ThemeChoice;
  save: SaveTheme;
}>): JSX.Element {
  // Follows the choice the page loads (#2285).
  const [choice, setChoice] = useLoadedState(initial);
  const { failed, store } = useThemeSave(save);
  const bandId = useId();
  const field = (name: string): FieldProps => ({
    name,
    readOnly: false,
    "aria-invalid": undefined,
    "aria-describedby": failed ? bandId : undefined,
    onInput: ignoreInput,
  });
  return (
    <div data-part="theme-row" className="flex flex-col gap-2">
      {/* The row's title: drawn here, and heard once, from the group's
          legend. */}
      <span aria-hidden="true" className="text-body font-semibold">
        {THEME_LEGEND}
      </span>
      <ChoiceList
        name="theme"
        legend={THEME_LEGEND}
        isLegendHeading
        options={THEME_CHOICES}
        optionLabels={THEME_LABELS}
        optionStep="sm"
        layout="segmented"
        value={choice}
        field={field}
        onChange={(next) => {
          setChoice(next);
          applyTheme(next);
          store(next);
        }}
      />
      {failed ? (
        <div id={bandId}>
          <FailureBand
            kicker={THEME_SAVE_KICKER}
            message={THEME_SAVE_MESSAGE}
            part="control-failure"
            onRetry={() => {
              store(choice);
            }}
          />
        </div>
      ) : undefined}
    </div>
  );
}
