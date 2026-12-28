import type { JSX, ReactNode } from "react";

import { Layout } from "../../../ui";
import type { BellState } from "../bell-state";
import { NotificationBell } from "./NotificationBell";

/**
 * `Layout` with the bell already in its slot. The counts come from the route's
 * own loader (`bellStateFn`), because a component may not make a server call.
 * Both are required, so a route cannot draw a dot where the number belongs.
 *
 * It is here and not in `ui/` because `ui/` may not import from `modules/`.
 */
export function BelledLayout({
  unreadCount,
  verdictsWaiting,
  children,
}: Readonly<BellState & { children: ReactNode }>): JSX.Element {
  return (
    <Layout
      bell={
        <NotificationBell
          unreadCount={unreadCount}
          verdictsWaiting={verdictsWaiting}
        />
      }
    >
      {children}
    </Layout>
  );
}
