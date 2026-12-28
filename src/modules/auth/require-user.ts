/**
 * The auth gates for server functions. A module-local copy is an eslint
 * error (`no-restricted-syntax`, eslint.config.js): the client needs one
 * error type to tell "sign in again" from "something broke".
 *
 * This file imports `@tanstack/react-start/server`, so no test can import
 * it and mutation testing cannot reach it. Keep decisions out of it: every
 * gate is built, and documented, in ./request-gates. Route loaders want
 * `requireSession` from ./functions, which redirects instead of throwing.
 */
import { getRequestHeaders } from "@tanstack/react-start/server";

import { auth } from "./instance";
import { gatesFor } from "./request-gates";
import { requestSession } from "./session";

export const {
  requireUserId,
  verifiedUserId,
  optionalVerifiedUserId,
  requireUserIdBeforeTerms,
  requireUserIdWhileLeaving,
  optionalUserId,
  currentSessionId,
  checkCurrentPassword,
  requireSignedInSince,
  changeCurrentPassword,
} = gatesFor(getRequestHeaders, { session: requestSession, auth });
