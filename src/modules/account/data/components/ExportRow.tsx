import { Link } from "@tanstack/react-router";
import type { JSX } from "react";

import type { ExportRowState } from "../../../../lib/contracts/data-export";
import { proseDayLabel } from "../../../../lib/dates";
import type { ViewerZone } from "../../../../lib/dates";
import {
  Bracketed,
  ControlFailureBand,
  PendingLabel,
  inFlight,
  useControlAction,
  useIdempotencyKey,
} from "../../../../ui";

/**
 * The row's sub-line for each state. A dead link reads the same whether it expired
 * or was someone else's.
 */
function subLine(
  state: ExportRowState,
  isLinkDead: boolean,
  viewer: ViewerZone,
): string {
  switch (state.state) {
    case "idle": {
      return isLinkDead
        ? "That link doesn't work anymore. Choose Get a copy for a new one."
        : "Runs, closet, kits, verdicts and photos";
    }
    case "preparing": {
      return "We'll email a link when it's ready.";
    }
    case "ready": {
      // On the home zone, passed explicitly so the server's first paint
      // and the browser's agree (R-96 (3)). A day alone, so no UTC mark.
      return `Emailed. The link works until ${proseDayLabel(state.expiresAt, viewer.homeZone)}.`;
    }
    case "failed": {
      return "Your export didn't finish, and it doesn't count as today's.";
    }
    case "failed-wait": {
      return "Your export didn't work again. You can ask for another tomorrow.";
    }
    case "too-large": {
      return "Your data is too large for a copy here. We'll make one by hand and email it to you.";
    }
  }
}

/**
 * U1's "Export your data" row. One a day: on the day a copy is ready the row offers
 * it instead of a new one. One key per press (law 8b), rotated once the server has
 * it.
 */
export function ExportRow({
  state,
  isLinkDead = false,
  request,
  onRequested,
  viewer,
}: Readonly<{
  state: ExportRowState;
  /**
   * The runner's clock, for the link's last day (R-96 (3)).
   */
  viewer: ViewerZone;
  /**
  Whether a refused download link opened this page (`?export=expired`).
  */
  isLinkDead?: boolean | undefined;
  request: (input: {
    data: { idempotencyKey: string };
  }) => Promise<ExportRowState>;
  /**
  After the server answered: the route reloads the row's state.
  */
  onRequested: () => Promise<void>;
}>): JSX.Element {
  const { idempotencyKey, rotate } = useIdempotencyKey();
  const control = useControlAction<[]>({
    action: () => request({ data: { idempotencyKey } }),
    kicker: "Not started",
    onSuccess: async () => {
      rotate();
      await onRequested();
    },
  });
  return (
    <li data-part="export-row" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 border-b border-hairline py-3">
        <span className="flex flex-col gap-1">
          <span className="text-body font-semibold">Export your data</span>
          <span className="text-small text-muted">
            {subLine(state, isLinkDead, viewer)}
          </span>
        </span>
        <ExportAction
          state={state}
          pending={control.pending}
          onRequest={() => {
            void control.run();
          }}
        />
      </div>
      <ControlFailureBand
        failure={control.failure}
        onRetry={control.retry}
        retryRef={control.retryRef}
      />
    </li>
  );
}

function ExportAction({
  state,
  pending,
  onRequest,
}: Readonly<{
  state: ExportRowState;
  pending: boolean;
  onRequest: () => void;
}>): JSX.Element | undefined {
  // Nothing to press until another export may be asked for.
  if (state.state === "failed-wait" || state.state === "too-large") {
    return undefined;
  }
  if (state.state === "preparing") {
    return <Bracketed className="shrink-0">Preparing</Bracketed>;
  }
  if (state.state === "ready") {
    // A file the server answers with, not a page: fetched by the browser
    // as a download, never drawn by the router.
    return (
      <Link
        to="/account/export/$token"
        params={{ token: state.token }}
        reloadDocument
        download
        className="target shrink-0 text-body font-bold text-cold-text no-underline"
      >
        Download
      </Link>
    );
  }
  return (
    <button
      type="button"
      {...inFlight(pending)}
      onClick={onRequest}
      className="target shrink-0 cursor-pointer border-none bg-transparent p-0 text-body font-bold text-cold-text"
    >
      <PendingLabel
        label={state.state === "failed" ? "Try again" : "Get a copy"}
        pendingLabel="Preparing"
        pending={pending}
        // Flush right, the row's edge (#632 B-09).
        align="end"
      />
    </button>
  );
}
