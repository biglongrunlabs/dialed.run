/**
 * The answers a request can get that are not "here it is": the thing is not
 * there, or it is not yours, or an upstream failed.
 *
 * **Keep the first two distinct.** They are the same 404 to a stranger on
 * purpose, but a handler that cannot tell them apart cannot decide which one to
 * hide.
 */

/**
 * The row is not there — or, to this viewer, might as well not be.
 *
 * Carries `isNotFound` because TanStack's router duck-types on it: its own
 * `notFound()` returns a plain options object rather than an Error, and the
 * house `only-throw-error` rule refuses to throw that. So a real Error with
 * the marker is what lets a loader answer 404 instead of crashing.
 */
export class NotFoundError extends Error {
  readonly isNotFound = true;

  constructor(message = "not found") {
    super(message);
    this.name = "NotFoundError";
  }
}

/**
 * What `read` answers, or nothing when the row is not there: a reader
 * that answers "nothing" for a missing row, where a loader would answer
 * 404. Anything else it throws is still thrown.
 */
export async function unlessNotFound<T>(
  read: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof NotFoundError) return undefined;
    throw error;
  }
}

/**
 * The row exists and belongs to somebody else. Not `NotFoundError`, even where
 * the caller sees the same answer (see above).
 */
export class ForbiddenError extends Error {
  constructor(message = "not allowed") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/**
 * An upstream we do not control did not give us what we asked for. The `name` is
 * what a handler matches and a human reads in a report, so each subclass passes
 * its own.
 *
 * Not one of the two above: those would say the row is missing when nobody
 * could reach the shop.
 */
export class UpstreamError extends Error {
  constructor(name: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = name;
  }
}
