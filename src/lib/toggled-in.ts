/**
 * The set with `member` added if it was absent, removed if it was present.
 * Always a new set: React does not see a change to the one passed in.
 */
export function toggledIn<TMember>(
  set: ReadonlySet<TMember>,
  member: TMember,
): Set<TMember> {
  const next = new Set(set);
  if (next.has(member)) next.delete(member);
  else next.add(member);
  return next;
}
