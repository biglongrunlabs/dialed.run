/**
 * The tags a public page is stored under at the edge, and what a purge
 * names (D-154): `entry:<id>`, `runner:<userId>` and `handle:<handle>`.
 *
 * In `lib` because `safety/rules` builds them and `ops/public-web`, which
 * purges by them, imports `safety/rules`. Pages and purges read the same
 * functions, so a page cannot be stored under a tag no purge names.
 */

/**
The tag naming one kit's page and card.
*/
export function entryCacheTag(entryId: string): string {
  return `entry:${entryId}`;
}

/**
 * The tag naming everything a runner has on the open web, so one purge
 * covers a ban, a leaving or a handle change.
 */
export function runnerCacheTag(userId: string): string {
  return `runner:${userId}`;
}

/**
 * The tag naming the page at `/@<handle>`, public or not, so the not-public
 * page goes when a profile is made public. It says nothing about whether
 * anyone holds the handle. `handle` is the normalized one, so `/@Maya` and
 * `/@maya` share it.
 */
export function handleCacheTag(handle: string): string {
  return `handle:${handle}`;
}

/**
 * Purges these tags in the background: it never throws and never delays the
 * write that asked (law 5). Handed to the writer, whose caller picks how the
 * purge is counted (`ops`' `purgePublicPagesFor` or `purgePublicPages`).
 */
export type PurgeTags = (tags: readonly string[]) => void;

/**
 * What taking a kit back purges: the kit's own page and card, and every
 * page of its runner's that lists it (the public profile). One purge for
 * both, since a purge is rate-limited per call, not per tag.
 */
export function kitCacheTags(runnerId: string, entryId: string): string[] {
  return [entryCacheTag(entryId), runnerCacheTag(runnerId)];
}

/**
 * What a change to a runner's profile purges: everything public of theirs
 * (`runner:`), and the not-public page cached at their handle's path, which
 * carries only the handle's tag. Only the runner's when they hold no
 * handle, since no page is at a path then.
 */
export function profileCacheTags(
  runnerId: string,
  handle: string | null | undefined,
): string[] {
  const runner = runnerCacheTag(runnerId);
  return typeof handle === "string"
    ? [runner, handleCacheTag(handle)]
    : [runner];
}

/**
 * The kits and runners a purge names, read back from its tags: the public
 * photo reconcile works through them, so every path that takes a page back
 * takes its photos' copies back too. A handle's tag names neither, and is
 * left out.
 */
export interface TaggedScope {
  readonly entryIds: readonly string[];
  readonly runnerIds: readonly string[];
}

export function scopeOfTags(tags: readonly string[]): TaggedScope {
  return {
    entryIds: idsTagged(tags, entryCacheTag("")),
    runnerIds: idsTagged(tags, runnerCacheTag("")),
  };
}

/**
Each distinct id after `prefix`, among the tags that carry it.
*/
function idsTagged(tags: readonly string[], prefix: string): string[] {
  const ids = tags
    .filter((tag) => tag.startsWith(prefix))
    .map((tag) => tag.slice(prefix.length));
  return [...new Set(ids)];
}
