/**
 * What a runner is called anywhere the feed names one, in words: `@maya`,
 * or "A runner" for an account that has no handle yet.
 *
 * The "@" is part of the name (round 26 #7, "@ included"), so it is in the
 * text a screen reader reads and a sentence quotes, not drawn beside it.
 */
export function handleText(username: string | null | undefined): string {
  return typeof username === "string" ? `@${username}` : "A runner";
}

/**
 * A handle is a name, not data (round 26 #7): never mono, one weight
 * everywhere. Lowercase is the stored form, and size is inherited from the
 * placement.
 */
export function Handle({
  username,
}: Readonly<{ username: string | null | undefined }>) {
  return (
    <span className="font-sans font-semibold">{handleText(username)}</span>
  );
}
