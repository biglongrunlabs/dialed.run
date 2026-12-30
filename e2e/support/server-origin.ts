import process from "node:process";

/**
 * The environment variable `playwright.config.ts` puts the server's origin
 * in. Unset, there is no server to ask, and the helpers open the files.
 *
 * It is apart from `./server-storage` because knip loads the config too,
 * and Wrangler, which that file imports, does not load there.
 */
export const SERVER_ORIGIN_VARIABLE = "E2E_SERVER_ORIGIN";

export function serverOrigin(): string | undefined {
  const origin = process.env[SERVER_ORIGIN_VARIABLE];
  return origin === "" ? undefined : origin;
}

/**
 * Runs `work` with the helpers pointed at `origin` instead of this
 * worker's own server: the setup signs accounts up on every server
 * (`accounts.setup.ts`).
 */
export async function onServer<T>(
  origin: string,
  work: () => Promise<T>,
): Promise<T> {
  const own = process.env[SERVER_ORIGIN_VARIABLE];
  process.env[SERVER_ORIGIN_VARIABLE] = origin;
  try {
    return await work();
  } finally {
    process.env[SERVER_ORIGIN_VARIABLE] = own;
  }
}
