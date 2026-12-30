import { redirect } from "@tanstack/react-router";

/**
 * A missing run is a 404, not a crash. A real Error, because
 * `only-throw-error` rejects throwing TanStack's `notFound()` object, with
 * the `isNotFound` marker the router duck-types on.
 *
 * In its own file because a route imports it, and so the browser does:
 * nothing here may reach the database schema or `env`.
 */
export class RunNotFoundError extends Error {
  readonly isNotFound = true;
}

export function runOrNotFound<T>(run: T | undefined): T {
  if (run === undefined) throw new RunNotFoundError("Run not found.");
  return run;
}

/**
 * The answer for the retired import status page's URL: A1, where every
 * outcome shows.
 */
export function backToUpload(): never {
  throw redirect({ to: "/runs/new" });
}

/**
 * Run detail is for a run before its kit: one with an entry goes to its post
 * once it has a verdict, and to its verdict before then.
 */
export function beforeItsEntry<
  T extends { entryId: string | undefined; hasVerdict: boolean },
>(run: T): T {
  const { entryId } = run;
  if (entryId === undefined) return run;
  throw redirect(
    run.hasVerdict
      ? { to: "/feed/entry/$entryId", params: { entryId } }
      : { to: "/feed/verdict/$entryId", params: { entryId } },
  );
}
