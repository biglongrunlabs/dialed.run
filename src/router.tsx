import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";

import { navTransitionTypes } from "./lib/browser/nav-transition";
import { routerSsr } from "./lib/csp-nonce";
import { NotFound, RouteFailed } from "./modules/auth/components/SystemState";
import { bellLoader } from "./modules/notifications/components/bell-loader";
import { bellStateFn } from "./modules/notifications/functions";
import { routeTree } from "./routeTree.gen";

/**
 * The system states' bell (PR #104): the shell's bell for a page no loader
 * of ours ran for, read after mount. One function for the module, so the
 * states' effect sees the same one on every render and asks once.
 */
const loadBell = bellLoader(() => bellStateFn());

function NotFoundPage() {
  return <NotFound loadBell={loadBell} />;
}

function RouteFailedPage(props: Readonly<ErrorComponentProps>) {
  return <RouteFailed {...props} loadBell={loadBell} />;
}

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    /**
     * A page loaded early, on hover, is read again on the click (#2531).
     * Nobody waits for that second read. Trusting the early one, even for
     * 5 seconds, would show a page from before a change unless every change
     * in the app dropped it, and a page out of date is worse than a second
     * read. Look again if database reads become a cost or a limit.
     */
    defaultPreloadStaleTime: 0,
    /**
     * The navigation type comes from the edge, not the destination.
     * `types` takes a function, evaluated per navigation, so the NAV table
     * lives in one file instead of on every `Link`; `false` skips the
     * transition, which is how `cut` is spelled.
     *
     * The decision is `src/lib/nav-types.ts`, which is tested directly. A
     * test cannot import this file (`routeTree.gen` pulls every route, and
     * a route pulls server functions), so nothing that branches belongs
     * here.
     */
    defaultViewTransition: { types: navTransitionTypes },
    /**
     * The system states in place of the framework's defaults.
     *
     * **No pending component, anywhere**, on purpose: without one the
     * router keeps the old screen up until the new one resolves, and the
     * tab label's breathing (`useSlowRoute`) is the only sign.
     */
    defaultNotFoundComponent: NotFoundPage,
    defaultErrorComponent: RouteFailedPage,
    /**
     * The request's CSP nonce (OPS-8), which `server.ts` mints and passes
     * as request context: the framework stamps it on every inline script
     * it writes, so the policy can refuse the ones it did not. The router
     * is built per request on the server, so this is read per request;
     * `lib/csp-nonce` holds the decision, including why a request with no
     * nonce throws in dev and only reports in production.
     */
    ssr: routerSsr(getGlobalStartContext, {
      DEV: import.meta.env.DEV,
      SSR: import.meta.env.SSR,
    }),
  });

  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
