import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { JSX, ReactNode } from "react";

import {
  ControlFailureBand,
  FormStatus,
  OutcomeTag,
  ToggleField,
  useControlAction,
} from "../../../ui";
import type { ControlAction, FieldProps } from "../../../ui";
import { whileFresh } from "../../../lib/seen-revision";

/**
 * What a switch that saves as it changes says once the save lands (D-185).
 */
export const SAVED_STATUS = "Saved.";

export const SAVED_TAG = "Saved";
export const NOT_SAVED_TAG = "Not saved";

export type SwitchOutcome = "saved" | "failed";

/**
 * A page's switches' one tag (382: SAVED "until another switch flips or
 * the page is left"). The scope remembers which switch flipped last; only
 * it shows its tag.
 */
const SwitchTags = createContext<
  { latest: string | undefined; claim: (id: string) => void } | undefined
>(undefined);

/**
 * The page whose switches share one tag: Privacy. A switch with no scope
 * around it (Notifications, A3's sheet) is the only one on its surface,
 * so its tag stays until it flips again.
 */
export function SwitchTagScope({
  children,
}: Readonly<{ children: ReactNode }>): JSX.Element {
  const [latest, claim] = useState<string>();
  const tags = useMemo(() => ({ latest, claim }), [latest]);
  return <SwitchTags.Provider value={tags}>{children}</SwitchTags.Provider>;
}

/**
 * A settings switch's save: `useControlAction`, with a status that also
 * says "Saved.", since a screen reader otherwise hears only the switch's
 * position (its tag is drawn, not said). The status clears as each attempt
 * starts, so a second save is announced again.
 *
 * **The switch moves as it is pressed**: it shows `asked` while the save
 * is in flight, and the saved state once it is not. What is written under
 * a switch follows the saved state. `tag` is the press's outcome while
 * this switch is the page's latest.
 */
export function useSavedSwitch<TArgs extends unknown[]>({
  action,
  onSuccess,
}: Readonly<{
  action: (...args: TArgs) => Promise<unknown>;
  onSuccess?: ((...args: TArgs) => void) | undefined;
}>): SavedSwitch<TArgs> {
  const [isSaved, setIsSaved] = useState(false);
  const [asked, setAsked] = useState<TArgs>();
  const { isLatest, claim } = useSwitchTag();
  const control = useControlAction<TArgs>({
    action,
    kicker: "Not changed",
    onSuccess: (...args) => {
      setIsSaved(true);
      onSuccess?.(...args);
    },
  });
  return {
    ...control,
    run: (...args) => {
      setIsSaved(false);
      setAsked(args);
      claim();
      return control.run(...args);
    },
    retry: () => {
      claim();
      control.retry();
    },
    status: isSaved ? SAVED_STATUS : control.status,
    asked: control.pending ? asked : undefined,
    tag: isLatest
      ? outcomeOf(isSaved, control.failure !== undefined)
      : undefined,
  };
}

/**
A saved switch's control: the press in flight, and its tag.
*/
export interface SavedSwitch<
  TArgs extends unknown[],
> extends ControlAction<TArgs> {
  /**
  What the press in flight asked for, while it is in flight.
  */
  asked: TArgs | undefined;
  tag: SwitchOutcome | undefined;
}

function outcomeOf(
  isSaved: boolean,
  isFailed: boolean,
): SwitchOutcome | undefined {
  if (isSaved) return "saved";
  return isFailed ? "failed" : undefined;
}

/**
 * Whether this switch flipped last on its page, and the claim each press
 * makes. With no scope, it is always the latest.
 */
function useSwitchTag(): { isLatest: boolean; claim: () => void } {
  const id = useId();
  const scope = useContext(SwitchTags);
  return {
    isLatest: scope === undefined || scope.latest === id,
    claim: () => {
      scope?.claim(id);
    },
  };
}

export function switchTag(
  outcome: SwitchOutcome | undefined,
): JSX.Element | undefined {
  if (outcome === "saved") return <OutcomeTag>{SAVED_TAG}</OutcomeTag>;
  return outcome === "failed" ? (
    <OutcomeTag isFailed>{NOT_SAVED_TAG}</OutcomeTag>
  ) : undefined;
}

/**
 * Where a switch's status goes. A screen has one status region
 * (Accessibility Contract rule 08): Privacy holds it and passes
 * `onAnnounce`; a switch alone on its surface (A3's sheet, Notifications)
 * draws its own.
 */
export function SwitchStatus({
  status,
  onAnnounce,
}: Readonly<{
  status: string;
  onAnnounce: ((status: string) => void) | undefined;
}>): JSX.Element | undefined {
  useAnnounced(status, onAnnounce);
  return onAnnounce === undefined ? (
    <FormStatus>{status}</FormStatus>
  ) : undefined;
}

/**
 * Hands a status up to the screen's one region each time it changes, and
 * never as it mounts: NEW RUNS remounts when a profile switch saves, and
 * forwarding its first, empty status would wipe the switch's "Saved."
 * before it is heard.
 *
 * From an effect, because a child may not set the page's state while it
 * renders.
 */
function useAnnounced(
  status: string,
  onAnnounce: ((status: string) => void) | undefined,
): void {
  const said = useRef(status);
  useEffect(() => {
    if (status === said.current) return;
    said.current = status;
    onAnnounce?.(status);
  }, [status, onAnnounce]);
}

type SavedSwitchRowProps = Readonly<{
  name: string;
  label: string;
  initial: boolean;
  /**
  The switch's revision as loaded, which its first press sends (design 321).
  */
  initialRevision: number;
  describedBy: string;
  /**
   * Saves the switch, held to the revision the screen holds (design 321,
   * #1403): answers the new revision, which the next press sends.
   */
  save: (isOn: boolean, seenRevision: number) => Promise<SavedRevision>;
  /**
   * Re-reads the page after a press its switch had moved on from, so the
   * switch shows where it stands and its next press holds that.
   */
  onStale?: (() => void) | undefined;
  /**
  Tells a caller that shows the setting elsewhere what it now is.
  */
  onSaved?: ((isOn: boolean) => void) | undefined;
  /**
  The screen's one status region, when the screen has one.
  */
  onAnnounce?: ((status: string) => void) | undefined;
  children?: ((isOn: boolean) => ReactNode) | undefined;
}>;

/**
 * One setting that saves as it switches (D-185). `children` is given the
 * saved position, not the pressed one, so its words never say something
 * the server has not agreed to.
 *
 * `describedBy` names what describes the switch: the line `children`
 * draws, or a line the caller draws above it.
 */
export function SavedSwitchRow(props: SavedSwitchRowProps): JSX.Element {
  // The saved value can arrive late: Back to a settings page draws the
  // route's cached data, then its reload.
  const [isOn, setIsOn] = useFollowedState(
    props.initial,
    props.initialRevision,
  );
  const revision = useSeenRevision(props.initialRevision);
  // The press carries the revision it was made at, so Try again sends
  // that one, not one a read since has brought (design 321): a retry of
  // a press whose answer was lost must not ride on a newer revision.
  const control = useSavedSwitch<[boolean, number]>({
    action: (next, seen) =>
      revision.save(() => props.save(next, seen), props.onStale),
    onSuccess: (next) => {
      setIsOn(next);
      props.onSaved?.(next);
    },
  });
  const isShownOn = control.asked?.[0] ?? isOn;
  return (
    <>
      <SwitchStatus status={control.status} onAnnounce={props.onAnnounce} />
      <ToggleField
        name={props.name}
        label={props.label}
        isSwitch
        field={toggleFieldProps(props.describedBy, control.pending)}
        isOn={isShownOn}
        tag={switchTag(control.tag)}
        onChange={(next) => {
          void control.run(next, revision.seen);
        }}
      />
      {props.children?.(isOn)}
      <ControlFailureBand
        failure={control.failure}
        onRetry={control.retry}
        retryRef={control.retryRef}
      />
    </>
  );
}

export interface SavedRevision {
  revision: number;
}

/**
 * State that starts at `loaded` and starts again whenever a newer
 * `version` of it arrives (the page read again), keeping what was set in
 * between until then. Followed by version, not by value: a page read
 * again can bring back the value first loaded while a press here changed
 * it since, and the newer read is still the truth (design 321).
 */
export function useFollowedState<T>(
  loaded: T,
  version: number,
): [T, (value: T) => void] {
  const [value, setValue] = useState(loaded);
  const [held, setHeld] = useState(version);
  if (version !== held) {
    setHeld(version);
    setValue(loaded);
  }
  return [value, setValue];
}

/**
 * The revision a control holds as the state its screen saw: the loaded
 * one, then the one each save answers. A refused `save` asks the page to
 * read itself again (`onStale`), since the revision it held was old.
 */
export function useSeenRevision(initial: number): {
  seen: number;
  save: (
    press: () => Promise<SavedRevision>,
    onStale: (() => void) | undefined,
  ) => Promise<void>;
} {
  const [seen, setSeen] = useFollowedState(initial, initial);
  return {
    seen,
    save: async (press, onStale) => {
      const { revision } = await whileFresh(press, onStale);
      setSeen(revision);
    },
  };
}

/**
 * A saved-on-toggle switch's field props. It has no validation, so it is
 * never invalid and its input handler has nothing to clear.
 */
export function toggleFieldProps(
  hintId: string,
  isPending: boolean,
): (name: string) => FieldProps {
  return (name) => ({
    name,
    readOnly: isPending,
    "aria-invalid": undefined,
    "aria-describedby": hintId,
    onInput: noop,
  });
}

function noop(): void {
  // Nothing to clear.
}
