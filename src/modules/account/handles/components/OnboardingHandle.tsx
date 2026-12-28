import type { JSX } from "react";

import {
  ControlFailureBand,
  PendingLabel,
  inFlight,
  useControlAction,
} from "../../../../ui";
import { whileFresh } from "../../../../lib/seen-revision";
import type { RenameNotice } from "../username";
import { HandleForm, type Claim } from "./HandleForm";
import { HandleStep } from "./HandleStep";

/**
O0's Keep as the server function takes it: the placeholder shown.
*/
type Keep = (input: { data: { shown: string } }) => Promise<unknown>;

/**
 * "Keep @runner_4821 for now": the re-pick is dismissed and the placeholder
 * stays.
 */
function KeepPlaceholder({
  current,
  keep,
  onKept,
  onStale,
}: Readonly<{
  current: string;
  keep: Keep;
  onKept: () => void | Promise<void>;
  onStale: (() => void) | undefined;
}>): JSX.Element {
  const keeping = useControlAction<[]>({
    kicker: "Not kept",
    // Held to the placeholder shown (#1408): a later rename's is another.
    action: () => whileFresh(() => keep({ data: { shown: current } }), onStale),
    onSuccess: onKept,
  });
  return (
    <div className="flex flex-col gap-4">
      <ControlFailureBand
        failure={keeping.failure}
        onRetry={keeping.retry}
        retryRef={keeping.retryRef}
      />
      <button
        type="button"
        {...inFlight(keeping.pending)}
        onClick={() => {
          void keeping.run();
        }}
        className="target cursor-pointer self-start border-none bg-transparent p-0 text-body font-semibold text-ink underline underline-offset-4"
      >
        <PendingLabel
          label={`Keep @${current} for now`}
          pendingLabel="Keeping"
          pending={keeping.pending}
        />
      </button>
    </div>
  );
}

/**
 * O0, in one of two forms: the first pick; or, with a `notice`, the re-pick
 * a moderator's rename owes, which Save username or Keep ends.
 */
export function OnboardingHandle({
  notice,
  current,
  claim,
  keep,
  onFirstHandle,
  onRepicked,
  onStale,
}: Readonly<{
  notice: RenameNotice | undefined;
  /**
   * The handle held now, if any: a first pick reached again by Back from
   * O1 is held to it (#1408), not to having none.
   */
  current?: string | undefined;
  claim: Claim;
  keep: Keep;
  /**
  Reads the page again when a press was refused because the handle moved.
  */
  onStale?: (() => void) | undefined;
  /**
  After the first pick: on to O1. Each returns its navigation, so the button keeps working until the page has gone (#1254).
  */
  onFirstHandle: () => void | Promise<void>;
  /**
  After Save username or Keep: home.
  */
  onRepicked: () => void | Promise<void>;
}>): JSX.Element {
  return (
    <HandleStep notice={notice}>
      {notice === undefined ? (
        <HandleForm
          carry="page"
          claim={claim}
          shown={current}
          onStale={onStale}
          submitLabel="Next"
          pendingLabel="Checking"
          successMessage="Username saved."
          onClaimed={onFirstHandle}
        />
      ) : (
        <>
          <HandleForm
            carry="page"
            claim={claim}
            shown={notice.current}
            onStale={onStale}
            isRuleOnly
            submitLabel="Save username"
            pendingLabel="Saving"
            successMessage="Username saved."
            onClaimed={onRepicked}
          />
          <KeepPlaceholder
            current={notice.current}
            keep={keep}
            onKept={onRepicked}
            onStale={onStale}
          />
        </>
      )}
    </HandleStep>
  );
}
