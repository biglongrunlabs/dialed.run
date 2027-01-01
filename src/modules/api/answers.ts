/**
 * What a row's `run` may answer besides a body and `NOT_FOUND` (design
 * 370 §A3): a forwarded sign-in's refusal, a body with the session's
 * bearer beside it, a response a module made whole (design 374), and a
 * failure its module already reported. Apart from `./operations`, which
 * turns them into results, so the forwarder that makes them imports no
 * table.
 */
import type { ApiProblemCode } from "../../lib/contracts/api-v1/problems";

export type ForwardRefusal = Extract<
  ApiProblemCode,
  "CREDENTIALS_REFUSED" | "RATE_LIMITED" | "ACCOUNT_UNAVAILABLE"
>;

/**
 * The refusals a row can come back with from what it called: a forwarded
 * sign-in's, or a module's, thrown (`./thrown`) or returned as a value.
 */
export type RowRefusal =
  | ForwardRefusal
  | PhotoProblem
  | Extract<
      ApiProblemCode,
      "AUTH_REQUIRED" | "CONFLICT" | "DAILY_LIMIT" | "LINK_DENIED"
    >;

/**
What a photo's row can come back with (design 393, `./photo-refusals`).
*/
export type PhotoProblem = Extract<
  ApiProblemCode,
  | "CONFLICT"
  | "KIT_PHOTOS_FULL"
  | "PAYLOAD_TOO_LARGE"
  | "PHOTOS_BEING_CHECKED"
  | "PHOTO_TYPE_UNSUPPORTED"
  | "PHOTO_UNREADABLE"
  | "RATE_LIMITED"
>;

/**
The header a create's key arrives in, and what a 400 about it names.
*/
export const KEY_HEADER = "Idempotency-Key";

/**
 * What a row's `run` answers for a failure its module already reported:
 * a 500 with no second report from the frame.
 */
export const REPORTED_FAILURE = { answer: "reported-failure" } as const;

/**
 * What a row's `run` answers for a refusal it was handed by what it
 * called: the catalog's code, never the far side's words.
 */
export class Refused {
  readonly code: RowRefusal;
  /**
  How many seconds until a limit lets the caller try again, when it said.
  */
  readonly retryAfterS: number | undefined;
  /**
  How many a day the limit allows, on a `DAILY_LIMIT`.
  */
  readonly limit: number | undefined;

  constructor(code: RowRefusal, retryAfterS?: number, limit?: number) {
    this.code = code;
    this.retryAfterS = retryAfterS;
    this.limit = limit;
  }
}

/**
 * An answer that carries one value, which its class tells the reader how
 * to send.
 */
class Holds<Value> {
  readonly value: Value;

  constructor(value: Value) {
    this.value = value;
  }
}

/**
 * What a row's `run` answers for a member of the body that its module,
 * not its schema, could not read: a 400 naming the member.
 */
export class Unreadable extends Holds<string> {}

/**
 * What a row that creates answers: the body, parsed by the row's schema
 * as any other, and the path of what was made, sent as `Location`.
 */
export class Created {
  readonly body: unknown;
  readonly location: string;

  constructor(body: unknown, location: string) {
    this.body = body;
    this.location = location;
  }
}

/**
 * What a row's `run` answers for a response a module made whole (a closet
 * piece's or a kit's photo): sent as it is, and never parsed as JSON.
 */
export class Served extends Holds<Response> {}

/**
 * What a row's `run` answers for a session it made: the body, parsed by
 * the row's schema as any other, and the session's bearer, sent as a
 * header and never in the body.
 */
export class WithBearer {
  readonly body: unknown;
  readonly token: string;

  constructor(body: unknown, token: string) {
    this.body = body;
    this.token = token;
  }
}
