/**
 * Facts about the signed-in runner that the browser may keep until the
 * session changes, so a navigation does not ask the server again.
 *
 * Only for a fact that **cannot become false while the session lasts
 * without the server saying so**. "Has a handle" is the one today
 * (`modules/account/route-decisions`' `gateOnHandle`): a handle is renamed,
 * never cleared. Newer terms published under an open tab make it stale, but
 * every server function then refuses the runner, and that refusal forgets
 * the memo (`ui/terms-refusal`, D-96). Anything that can flip back with no
 * refusal to say so belongs in a loader.
 *
 * **Keyed to the runner.** The memo is per tab, so the last-heard owner is
 * kept in `localStorage`, which every tab shares: a sign-in as somebody
 * else in a second tab then unkeys this tab's facts. Where `localStorage`
 * is missing or refused the owner is kept in this module.
 *
 * **Browser only.** Module state in a Worker isolate is shared by every
 * request it serves, so one runner's fact would be read in another's server
 * render. Callers must check they are in the browser before they call.
 */

/**
The shared key. Changing it only costs every tab one extra question.
*/
export const SESSION_OWNER_KEY = "dialed.run:session-owner";

interface OwnerStore {
  readonly read: () => string | undefined;
  readonly write: (owner: string | undefined) => void;
}

/**
 * This tab's own answer, held in a closure rather than a module-level
 * object. A plain `{ owner: undefined }` literal is indistinguishable from
 * `{}` until something reads the (absent) key back — Stryker proved it, and
 * a closed-over `let` has no key to drop.
 */
function tabScopedStore(): OwnerStore {
  let owner: string | undefined;
  return {
    read: () => owner,
    write: (next) => {
      owner = next;
    },
  };
}

const tabStore: OwnerStore = tabScopedStore();

function sharedStore(storage: Storage): OwnerStore {
  return {
    read: () => storage.getItem(SESSION_OWNER_KEY) ?? undefined,
    write: (owner) => {
      if (owner === undefined) storage.removeItem(SESSION_OWNER_KEY);
      else storage.setItem(SESSION_OWNER_KEY, owner);
    },
  };
}

/**
 * The shared store when there is one. Reading `localStorage` itself throws
 * in a browser set to block site data, so the probe is guarded too.
 */
function ownerStore(): OwnerStore {
  try {
    return "localStorage" in globalThis
      ? sharedStore(globalThis.localStorage)
      : tabStore;
  } catch {
    return tabStore;
  }
}

function writeOwner(owner: string | undefined): void {
  try {
    ownerStore().write(owner);
  } catch {
    // Nothing is remembered below without a readable owner, so a failed
    // write only means asking again.
  }
}

/**
 * Each runner's facts, as `[userId, fact]` pairs: a runner who signs back
 * in finds theirs again. No pair without an owner is ever added, so a read
 * for nobody misses without a guard.
 */
const remembered = new Set<string>();

function pair(owner: string | undefined, fact: string): string {
  return JSON.stringify([owner, fact]);
}

/**
The server said who is signed in, or that nobody is.
*/
export function noteSessionOwner(userId: string | undefined): void {
  writeOwner(userId);
}

export function rememberForSession(userId: string, fact: string): void {
  writeOwner(userId);
  remembered.add(pair(userId, fact));
}

/**
 * A refused read (a blocked store) is the same as no owner: the next
 * navigation asks, which is always correct.
 */
export function isRememberedForSession(fact: string): boolean {
  try {
    return remembered.has(pair(ownerStore().read(), fact));
  } catch {
    return false;
  }
}

/**
 * Called by every sign-in and sign-out on this page (Google's is not on it),
 * and by a refusal that says a fact went stale. Clearing
 * the shared owner is what tells the other tabs.
 */
export function forgetSession(): void {
  remembered.clear();
  writeOwner(undefined);
}
