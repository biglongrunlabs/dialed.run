/**
 * `account/terms`: which terms a runner accepted, and the legal and
 * open-source pages. `auth` and account's sub-modules use this door; account's
 * own `functions.ts` and `route-decisions.ts`, and the components, import the
 * files directly.
 */
export {
  currentTermsVersion,
  latestAcceptanceOf,
  signUpAcceptances,
  termsStanding,
  termsStandingOf,
} from "./terms-acceptance";
