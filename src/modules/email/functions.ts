/**
 * Server-fn glue for the email module (imported directly by route files,
 * per modules/auth's pattern) — keeps this module's other files loadable
 * in the vitest workers pool with no TanStack virtual entries.
 */
import { createServerFn } from "@tanstack/react-start";

import { coreDb, env, primaryCoreDb } from "../../env";
import { requireUserId } from "../auth";
import {
  linkSearchInput,
  notificationSettingsInput,
  resubscribeInput,
} from "./inputs";
import { readByLink, switchByLink } from "./landing";
import { setEmailPreference } from "./preferences";
import { notificationSettings } from "./settings";

function db() {
  return coreDb();
}

/**
 * The unsubscribe landing's loader: reads the link and changes nothing
 * (D-64) — the landing asks.
 */
export const unsubscribeLinkQuery = createServerFn({ method: "GET" })
  .validator((data: unknown) => linkSearchInput.parse(data))
  .handler(async ({ data }) =>
    readByLink(db(), env.UNSUBSCRIBE_SECRET, data.search),
  );

export const unsubscribeFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => linkSearchInput.parse(data))
  .handler(async ({ data }) =>
    switchByLink(primaryCoreDb(), env.UNSUBSCRIBE_SECRET, data.search, false),
  );

export const resubscribeFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => resubscribeInput.parse(data))
  .handler(async ({ data }) =>
    switchByLink(
      primaryCoreDb(),
      env.UNSUBSCRIBE_SECRET,
      data.search,
      true,
      data.seenRevision,
    ),
  );

export const notificationSettingsQuery = createServerFn({
  method: "GET",
}).handler(async () => notificationSettings(db(), await requireUserId()));

export const saveNotificationSettingsFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => notificationSettingsInput.parse(data))
  .handler(async ({ data }) =>
    setEmailPreference(
      primaryCoreDb(),
      await requireUserId(),
      "run_reminder",
      data.runReminder,
      data.seenRevision,
    ),
  );
