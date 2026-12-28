/**
 * The `session` scheme's words. Here so the API's frame and the auth side
 * that builds the gate read one shape, and neither imports the other.
 */
import type { ApiProblemCode } from "./problems";

/**
 * The request gates a session row may name: those that answer a runner's
 * id or refuse (`modules/auth/request-gates.ts`). A row that writes what
 * other runners can see names `verifiedUserId`, as a server function would.
 * `requireUserIdWhileLeaving` holds any session a purge has not reached,
 * for a row every signed-in runner keeps, as sign-out is on the web.
 */
export type SessionGateName =
  | "requireUserId"
  | "verifiedUserId"
  | "requireUserIdBeforeTerms"
  | "requireUserIdWhileLeaving";

/**
 * Why a session is refused: each is one of the API's problem codes, as a
 * token's refusals are.
 */
export type SessionRefusal = Extract<
  ApiProblemCode,
  | "AUTH_REQUIRED"
  | "TERMS_NOT_ACCEPTED"
  | "EMAIL_UNCONFIRMED"
  | "ACCOUNT_LEAVING"
  | "FORBIDDEN"
>;

/**
 * Who a session row's handler acts for, and the session's own row, which
 * sign-out ends.
 */
export interface ApiSession {
  readonly userId: string;
  readonly sessionId: string;
}

/**
 * A session gate's answer, by value: the session it held, or why not.
 * `hasCredentials` is false when the request carried no `Authorization`
 * header at all, so a 401's challenge is a bare `Bearer`.
 */
export type SessionAnswer =
  | { readonly held: true; readonly session: ApiSession }
  | {
      readonly held: false;
      readonly refusal: SessionRefusal;
      readonly hasCredentials: boolean;
    };

/**
 * What each gate can refuse, in the order it asks: the OpenAPI document's
 * 401s and 403s for a session row. `test/api/session-gate-refusals.test.ts`
 * holds this to what each gate answers.
 */
export function sessionGateRefusals(): Readonly<
  Record<SessionGateName, readonly SessionRefusal[]>
> {
  const held = ["AUTH_REQUIRED", "ACCOUNT_LEAVING"] as const;
  return {
    requireUserId: [...held, "TERMS_NOT_ACCEPTED"],
    verifiedUserId: [
      ...held,
      "TERMS_NOT_ACCEPTED",
      "EMAIL_UNCONFIRMED",
      "FORBIDDEN",
    ],
    requireUserIdBeforeTerms: held,
    requireUserIdWhileLeaving: ["AUTH_REQUIRED"],
  };
}
