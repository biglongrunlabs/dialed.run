/**
 * What U1 Account shows about the signed-in runner (ACC-7, ACC-8): the
 * address, whether it is confirmed, and whether there is a password to
 * change — an account made with Google has none.
 */
import { and, eq } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";

import { account, user } from "../../../db/schema-auth";
import type { ExportRowState } from "../../../lib/contracts/data-export";
import type { ViewerZone } from "../../../lib/dates";
import { firstRowWhere, hasRowWhere } from "../../../lib/sql/keyed-read";
import { nowSeconds } from "../../../lib/now";
import { notificationSettings, type NotificationSettings } from "../../email";
import { viewerZone } from "../../notifications";
import { isStravaConnected } from "../../runs";
import { exportRowState } from "./data-exports";
import { currentTermsVersion, termsStanding } from "../terms";
import { usernameOf } from "../handles";

type Db = ReturnType<typeof drizzle>;

/**
 * The address and whether it is confirmed, with the runner's own clock for every
 * time the account pages print that is not a run's.
 */
export interface AddressView {
  readonly email: string;
  readonly isVerified: boolean;
  readonly viewer: ViewerZone;
}

export interface AccountView extends AddressView {
  readonly hasPassword: boolean;
}

export async function addressView(
  db: Db,
  userId: string,
): Promise<AddressView | undefined> {
  const [row, viewer] = await Promise.all([
    firstRowWhere(db, user, eq(user.id, userId)),
    viewerZone(db, userId),
  ]);
  return row && { email: row.email, isVerified: row.emailVerified, viewer };
}

/**
 * `undefined` for nobody signed in, or an account that is gone — Au4 is
 * reachable signed out.
 */
export async function accountView(
  db: Db,
  userId: string | undefined,
): Promise<AccountView | undefined> {
  if (userId === undefined) return undefined;
  const address = await addressView(db, userId);
  if (address === undefined) return undefined;
  return {
    ...address,
    hasPassword: await hasPasswordCredential(db, userId),
  };
}

/**
 * Whether the account signs in with a password. Better Auth's
 * email-and-password sign-up links a `credential` account holding the
 * hash; Google's links a `google` one. Making a read token asks it
 * (design 346).
 */
export async function hasPasswordCredential(
  db: Db,
  userId: string,
): Promise<boolean> {
  return hasRowWhere(
    db,
    account,
    account.id,
    and(eq(account.userId, userId), eq(account.providerId, "credential")),
  );
}

/**
 * A view of the signed-in runner's own account, for pages behind a
 * session. A session whose account is gone cannot happen — sessions
 * cascade with the user row — so this is the compiler's case, and it
 * fails loudly rather than drawing an empty page.
 */
export function signedInView<T>(view: T | undefined): T {
  if (view === undefined)
    throw new Error("signed in to an account that is gone");
  return view;
}

export async function ownAccountView(
  db: Db,
  userId: string,
): Promise<AccountView> {
  return signedInView(await accountView(db, userId));
}

/**
 * Everything the account's settings pages show. It asks for the terms standing
 * itself: its loader is one of the reads the terms gate lets through, and the page
 * is read only while the runner is behind.
 */
export async function accountPage(
  db: Db,
  userId: string,
  now = nowSeconds(),
  current: number | undefined = currentTermsVersion(),
): Promise<{
  account: AccountView;
  username: string | undefined;
  notifications: NotificationSettings;
  dataExport: ExportRowState;
  isStravaConnected: boolean;
  isBehindOnTerms: boolean;
}> {
  const [account, username, notifications, dataExport, strava, terms] =
    await Promise.all([
      ownAccountView(db, userId),
      usernameOf(db, userId),
      notificationSettings(db, userId),
      exportRowState(db, userId, now),
      isStravaConnected(db, userId),
      termsStanding(db, userId, current),
    ]);
  return {
    account,
    username,
    notifications,
    dataExport,
    isStravaConnected: strava,
    isBehindOnTerms: terms.state === "behind",
  };
}
