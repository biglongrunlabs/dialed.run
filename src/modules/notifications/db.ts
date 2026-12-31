/**
 * This module's Drizzle handle for dialed-core. `src/db/` may not import
 * `env` (only `src/env/` touches bindings), so the handle is named here.
 */

import { coreDb } from "../../env";

export function notificationsDb() {
  return coreDb();
}

export type NotificationsDb = ReturnType<typeof notificationsDb>;
