import { withInlineScriptHashes } from "./inline-script-hashes";
import { isPubliclyStorable } from "../public-web";
import { CSP_REPORT_PATH } from "./csp-report";
import { withSecurityHeaders } from "./security-headers";

/**
 * What `server.ts` calls: every response the Worker generates, with the
 * security headers, reporting CSP violations to our own collector
 * (`./csp-report`).
 *
 * Inline scripts are admitted by this request's `nonce`. An open-web path
 * has none, because its page may be stored at the edge (design 163): its
 * scripts are admitted by their hashes, and so are a not-found or an error
 * page's on that path. Only scripts carrying the request's `marker` are
 * hashed (SA-L08). An HTML page with a nonce is never left storable.
 */
export async function secureResponse(
  answered: Response,
  nonce: string | undefined,
  marker: string | undefined,
): Promise<Response> {
  const response = failureNeverStored(answered);
  // SA-L19: reports go to our own collector, never straight to Sentry.
  const reportUri = CSP_REPORT_PATH;
  if (nonce !== undefined && !isPubliclyStorable(response)) {
    return withSecurityHeaders(response, reportUri, { nonce });
  }
  if (nonce !== undefined && isHtml(response)) {
    return withSecurityHeaders(neverStored(response), reportUri, { nonce });
  }
  const { page, hashes } = await withInlineScriptHashes(response, marker);
  return withSecurityHeaders(page, reportUri, { hashes });
}

/**
 * SA-M15: a nonce means `server.ts` did not read the path as the open web,
 * so the root route may have read the session into this page. Such a page
 * is never left for the edge to store, whatever a route set. Only an HTML
 * document carries the root's answer: a share card or a server function's
 * own response keeps its `public`.
 */
function isHtml(response: Response): boolean {
  return String(response.headers.get("Content-Type")).includes("text/html");
}

/**
 * A failure is never left for the edge to store: a 5xx leaves as
 * `private, no-store`, whatever cache headers a handler set before it
 * failed. The open web's own not-found pages are 404s and keep theirs.
 */
function failureNeverStored(response: Response): Response {
  return response.status >= 500 && isPubliclyStorable(response)
    ? neverStored(response)
    : response;
}

function neverStored(response: Response): Response {
  const page = new Response(response.body, response);
  page.headers.set("Cache-Control", "private, no-store");
  return page;
}
