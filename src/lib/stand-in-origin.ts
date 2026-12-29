import { isLocalHttpOrigin } from "./local-hosts";

/**
 * Where an outside service is asked (#2438): at `real`, unless `setting`
 * names a stand-in for it. e2e sets one for each service its journeys
 * reach (`e2e/garmin/stub-origin.ts`), so no run waits on the service or
 * sends it made-up requests; no deployment sets any.
 *
 * **Only on this machine, twice over.** The stand-in is plain `http` on a
 * local host, and so is `ownAddress`, the app's own (`BETTER_AUTH_URL`).
 * A deployment's own address is `https`, so a setting made on one does
 * nothing, and no key is ever sent anywhere but its service. Both are
 * `unknown`, because a binding can be JSON: a value that is not a string
 * is ignored.
 */
export function standInOrigin(
  setting: unknown,
  ownAddress: unknown,
  real: string,
): string {
  return isLocal(setting) && isLocal(ownAddress)
    ? new URL(setting).origin
    : real;
}

function isLocal(address: unknown): address is string {
  return typeof address === "string" && isLocalHttpOrigin(address);
}
