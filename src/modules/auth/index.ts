/**
 * The auth module's public API.
 *
 * The `auth` instance lives in ./instance, which only auth's own files
 * import: no other module reaches it through this barrel.
 */

// Server-fn glue lives in ./functions, imported directly by route files.

export { authRequest } from "./auth-route";

// The shared auth gates. Other modules reach them here
// (`no-cross-module-deep-imports`). They pull @tanstack/react-start/server, so
// a test in the vitest workers pool cannot import this barrel; one that needs
// the errors imports ./auth-error, which stays framework-free.
export {
  checkCurrentPassword,
  currentSessionId,
  optionalUserId,
  optionalVerifiedUserId,
  requireSignedInSince,
  requireUserId,
  requireUserIdBeforeTerms,
  requireUserIdWhileLeaving,
  verifiedUserId,
} from "./require-user";
export { deploymentPosture } from "./create-auth";
export { sessionFromRequest } from "./session";
export { d1RequestDepsFromEnv, respondInD1Scope } from "./d1-request";
