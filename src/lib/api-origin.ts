/**
 * The read API's origin: the second host `wrangler.jsonc`'s `routes`
 * attaches, which serves `/v1/*` alone. `test/bindings-conformance.test.ts`
 * fails when the routes name another (law 10).
 */
export const API_ORIGIN = "https://api.dialed.run";
