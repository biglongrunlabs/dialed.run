import { UpstreamError } from "../../lib/errors";
import { readCappedText } from "../../lib/read-capped";
import { withoutBoundValues } from "../../lib/statement-error";

/**
 * The bounds every fetched page is held to, whichever path fetched it. Apart
 * from `fetch-page.ts`, which imports the proxy module that needs them too.
 */

/**
 * Measured: the eight sampled product pages run 619 kB to 2,450 kB, since a
 * Shopify theme renders the whole product JSON once per related product. This
 * clears them with room and stays far under a Worker's 128 MB: it guards
 * against a stream that never ends, and is not a budget.
 */
export const MAX_BYTES = 6 * 1024 * 1024;

/**
 * Any bounded-fetch failure. The consumer records it as a failed try, on the
 * product or on the link's read, and acks the message, so the queue does not
 * retry it. It cannot fail the save that named the link (law 5).
 */
export class PageFetchError extends UpstreamError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("PageFetchError", message, options);
  }
}

/**
 * The proxy had no room for the call: too many calls at once or in the
 * minute (429), or no credits left (402). It says nothing about the page
 * (#1431), so the product or the link's read is given its proxy call for
 * the day back, and the hourly sweep tries it again.
 */
export class ProxyBusyError extends PageFetchError {
  constructor(status: number) {
    super(`Proxy returned ${String(status)}`);
    this.name = "ProxyBusyError";
  }
}

/**
 * The database failed while a proxy call was being counted (#1883): it
 * says nothing about the page, so it is no `PageFetchError`. The queue
 * retries the job, and nothing is recorded against the product or its
 * link.
 *
 * Its message is the failure without its bound values, and it keeps no
 * cause, since a reporter that follows causes would send them.
 */
export class CountFailedError extends UpstreamError {
  constructor(error: unknown) {
    super(
      "CountFailedError",
      `Counting a proxy call failed: ${String(withoutBoundValues(error))}`,
    );
  }
}

/**
 * Read at most `limit` bytes of a fetched page (`lib/read-capped.ts` says
 * why it has to be a cap), failing as a `PageFetchError`.
 */
export async function readCapped(
  response: Response,
  limit = MAX_BYTES,
): Promise<string> {
  if (response.body === null) throw new PageFetchError("Page had no body");
  // `return await`: under workerd an inner rejection returned bare is
  // reported as unhandled before the outer promise adopts it (see
  // `fetch-page.ts`).
  return await readCappedText(
    response,
    limit,
    (detail) => new PageFetchError(`Page ${detail}`),
  );
}

/**
 * A fetch failure in one sentence for the Desk's Gave up. The page's own
 * status is named, since it is what an operator can act on; anything else is
 * kept as the row's raw detail.
 *
 * Takes the message, not the error: an abandoned product is listed from the
 * message it kept (R-119).
 */
export function pageFailureReason(message: string): string {
  // The proxy path says the same thing with a suffix ("Page returned 403
  // through the proxy", `firecrawl.ts`): the shop refused the proxy too,
  // which is the refusal an operator most needs named.
  const status = /^Page returned (\d{3})(?: through the proxy)?$/u.exec(
    message,
  )?.[1];
  if (status === undefined) return "The shop's page couldn't be read.";
  const isRefused = status === "401" || status === "403";
  return isRefused
    ? `The shop returned ${status}. It may be blocking us.`
    : `The shop returned ${status}.`;
}

/**
 * `work`, with whatever it throws made a `PageFetchError`, so the try is a
 * failed one and costs one counted fetch. The product job wraps the fetch
 * and the page's storage; a link's read wraps the fetch alone, and its
 * storage errors are the queue's to retry (#1458). A count the database
 * failed (`CountFailedError`) is thrown as itself, for the queue to retry.
 * The new error's message and cause are the thrown one without bound
 * values (`withoutBoundValues`): a failed D1 statement is named by its
 * first words and the database's reason, and anything else as it was
 * thrown.
 */
export async function beforeStored<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof PageFetchError || error instanceof CountFailedError) {
      throw error;
    }
    const scrubbed = withoutBoundValues(error);
    throw new PageFetchError(String(scrubbed), { cause: scrubbed });
  }
}
