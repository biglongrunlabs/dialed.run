/**
 * `account/verification`: confirming an address and changing it, the emailed
 * single-use links (deletion and API-token links included), and the mail auth
 * sends.
 */
export {
  changeLinkWithdrawal,
  claimFreshEmailLink,
  emailLinkSpend,
  markLinkSent,
  readEmailLink,
  withdrawClaimedLink,
  emailConfirmationRead,
  isUnconfirmed,
} from "./email-links";
export { authMail } from "./verification";
export type { ReadLink } from "./email-links";
export type {
  AuthMail,
  Background,
  OwedMail,
  PasswordCheck,
} from "./verification";
