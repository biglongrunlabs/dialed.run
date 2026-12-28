/**
 * The one sender: other modules call it, never the binding. Server-fn glue
 * stays in ./functions so the vitest workers pool can import this barrel.
 */
export { closureEmailKey, emailDebt } from "./debt";
export { maskedAddress } from "./landing";
export { deliverEmail, deliverOwedEmail, emailDepsFromEnv } from "./deliver";
export type { EmailDeps } from "./deliver";
export { notificationSettings } from "./settings";
export type { NotificationSettings } from "./settings";
export { oneClickUnsubscribeResponse } from "./one-click";
