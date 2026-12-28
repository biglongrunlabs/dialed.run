/**
 * zod without its JIT, for a CSP with no `'unsafe-eval'`.
 *
 * zod finds out whether it can compile a parser by trying
 * `new Function("")`, which this app's policy reports as a violation on
 * every page view even though zod catches the throw. `jitless` skips the
 * probe and the compile, and the interpreted parser gives the same results.
 *
 * **It has to be set before the first `z.object(...)` is built**, and
 * nearly every schema is built at module scope. **No module can guarantee
 * that in the production bundle**: zod shares a chunk with modules that
 * declare schemas, and a chunk's imports run before its own body, so a
 * `z.config({ jitless: true })` imported first by `router.tsx` still runs
 * too late. The dev server serves modules one by one and hides this.
 *
 * So this is a classic inline script in the `<head>`, which runs before any
 * module. It writes `globalThis.__zod_globalConfig`, where `z.config()`
 * keeps its settings; `test/lib/zod-jitless.browser.test.ts` pins that name
 * against the installed zod.
 *
 * The server needs none of it: zod skips the probe when the user agent is
 * Cloudflare's.
 */
export const ZOD_JITLESS_SCRIPT =
  "Object.assign((globalThis.__zod_globalConfig ??= {}), { jitless: true });";
