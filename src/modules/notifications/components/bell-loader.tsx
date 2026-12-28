import type { JSX } from "react";

import type { BellState } from "../bell-state";
import { NotificationBell } from "./NotificationBell";

/**
 * The bell for a page the router draws itself (the signed-in 404, the
 * loader-failed band). The read is handed in, because a component may not
 * import a server function, and so a test can reach this.
 */
export function bellLoader(
  read: () => Promise<BellState>,
): () => Promise<JSX.Element> {
  return async () => {
    const { unreadCount, verdictsWaiting } = await read();
    return (
      <NotificationBell
        unreadCount={unreadCount}
        verdictsWaiting={verdictsWaiting}
      />
    );
  };
}
