/**
 * TanStack Start's options (the framework reads `startInstance` from this
 * file by name). A test cannot import it (it pulls the framework's
 * entries), so what each adapter decides is in `lib/`.
 *
 * Start serializes a thrown `Error` as its
 * message alone; the adapters carry an auth signal's code, a field
 * refusal's issues, a control refusal's code and the not-found mark to the
 * client.
 *
 * **A server function answers only this app's own pages** (SA-M1). The
 * framework applies its CSRF middleware by default only to an app with no
 * `startInstance`, so this file must list it, for every method: a request
 * whose `Sec-Fetch-Site` is not `same-origin` (or, without one, whose
 * `Origin` or `Referer` is not this origin) answers 403 before its payload
 * is read. A loader's call during a server render is not checked here;
 * `lib/fetch-site` is for that.
 *
 * **A payload carries data, never a server function** (SA-M25):
 * `refuseServerFnArgument` comes first, under the framework's key.
 */
import { createSerializationAdapter } from "@tanstack/react-router";
import { createCsrfMiddleware, createStart } from "@tanstack/react-start";

import { signalAdapter } from "./lib/auth-signal";
import { controlRefusalAdapter } from "./lib/control-refusal";
import { notFoundAdapter } from "./lib/errors";
import { fieldRefusalAdapter } from "./lib/field-refusal";
import { refuseServerFnArgument } from "./lib/refuse-server-fn-argument";
import { statementScrub } from "./lib/statement-scrub";

const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware],
  // SA-L08: first, so it wraps every handler's error (lib/statement-scrub).
  functionMiddleware: [statementScrub],
  serializationAdapters: [
    createSerializationAdapter(refuseServerFnArgument),
    createSerializationAdapter(signalAdapter),
    createSerializationAdapter(fieldRefusalAdapter),
    createSerializationAdapter(controlRefusalAdapter),
    createSerializationAdapter(notFoundAdapter),
  ],
}));
