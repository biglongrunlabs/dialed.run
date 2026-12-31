import type { behaviours } from "./behaviours-data";
import type { Runner } from "./dsl";

/**
 * Behaviours whose specs no host runs yet, with what binds them. Their
 * specs still run against the sabotage drivers, which proves they can
 * fail. `test/architecture/acceptance-catalog.node.test.ts` checks that no
 * host runs one, and that every other spec has a host. A host runs a
 * feature's folder, so a spec that waits sits in a folder of its own.
 *
 * The cohort's spec waits for two hard stops in design 194: the cohort
 * cells table (a schema change) and the nightly rollup that fills it (a
 * new cron). Until both are built the request carries no cohort, and the
 * API driver's `nightPasses` refuses (`drivers/api/world.ts`).
 */
export const notYetBound = {
  "call.cohort-five-runners":
    "the cohort cells table and their nightly rollup, design 194's hard stops",
} as const satisfies Partial<Record<keyof typeof behaviours, string>>;

/**
The ports a runner acts through, without its handle.
*/
type Ports = Omit<Runner, "handle">;

/**
A port's method, as `closet.pieces`.
*/
type PortMethod = {
  [Port in keyof Ports]: `${Port}.${keyof Ports[Port] & string}`;
}[keyof Ports];

/**
 * What the HTTP driver (designs 371 and 395) does over `/v1` as neither
 * of its callers, and what it waits for: each is the in-process
 * driver's, composed in `acceptance/drivers/http/`. A key names a port
 * method, or the compiler refuses it.
 */
export const notYetOnHttp = {
  "closet.retirePiece": "a /v1 write that retires a piece",
  "runs.logRun": "a /v1 write that logs a run",
  "feed.follow": "a /v1 write that follows a runner",
  "call.forHour":
    "a Call by day and clock time: /v1/call takes no instant, as the port does",
} as const satisfies Partial<Record<PortMethod, string>>;
