/**
 * How the HTTP driver reaches `/v1` (design 371, B3): a request in, the
 * API's response out. In `npm test` that is the Worker's own `serveApi`
 * with its own deps, in process, over the spec's D1 (owner, 2026-12-11).
 * A deployed API would be another transport of the same shape.
 */
import { z } from "zod";

import { API_ORIGIN } from "../../../src/lib/api-origin";
import {
  type ApiProblem,
  apiProblemSchema,
} from "../../../src/lib/contracts/api-v1/problems";
import { apiSignedInSchema } from "../../../src/lib/contracts/api-v1/auth";
import { newUlid } from "../../../src/lib/ids";
import { apiDeps, serveApi } from "../../../src/modules/api";
import { attempt, fieldOf, refused, type Refusal } from "../../dsl";

const NOT_FOUND = 404;

export type Transport = (request: Request) => Promise<Response>;

/**
 * `serveApi` with the Worker's deps. The work it leaves running (a
 * token's `last_used_at`) is awaited before the answer is handed back, so
 * nothing of one request is still writing when the next one reads.
 */
export async function inProcess(request: Request): Promise<Response> {
  const kept: Promise<unknown>[] = [];
  const response = await serveApi(request, {
    ...apiDeps(),
    keepAlive: (work) => {
      kept.push(work);
    },
  });
  await Promise.all(kept);
  return response;
}

/**
 * An answer the API refused, as the problem it says it is. It fails the
 * spec as itself: a read the driver makes is one the spec expects to
 * succeed.
 */
export class ProblemAnswered extends Error {
  readonly status: number;
  readonly code: string;
  readonly issues: NonNullable<ApiProblem["issues"]>;

  constructor(status: number, code: string, issues: ApiProblem["issues"] = []) {
    super(`/v1 answered ${String(status)} ${code}`);
    this.name = "ProblemAnswered";
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

/**
`response`'s body, or the problem it answered, thrown.
*/
async function answered(response: Response): Promise<unknown> {
  const body = z.unknown().parse(await response.json());
  if (response.ok) return body;
  const { status, code, issues } = apiProblemSchema.parse(body);
  throw new ProblemAnswered(status, code, issues);
}

/**
A `GET` of a `/v1` path as `token`'s holder: its body, or the problem it answered.
*/
export type Read = (path: string) => Promise<unknown>;

export function reader(transport: Transport, token: string): Read {
  return async (path) => {
    const request = new Request(`${API_ORIGIN}${path}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    return answered(await transport(request));
  };
}

/**
 * A write to a `/v1` path as `bearer`'s holder, a `POST` unless `method`
 * says otherwise, with a key of its own for a row that takes one: its
 * body, or the problem it answered.
 */
export type Write = (
  path: string,
  body?: object,
  method?: "PUT",
) => Promise<unknown>;

export function writer(transport: Transport, bearer: string): Write {
  return async (path, body, method) => {
    const request = new Request(`${API_ORIGIN}${path}`, {
      method: method ?? "POST",
      headers: {
        authorization: `Bearer ${bearer}`,
        "content-type": "application/json",
        "idempotency-key": newUlid(),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return answered(await transport(request));
  };
}

/**
What a `/v1` path does with a photo, as `bearer`'s holder.
*/
export interface Photos {
  /**
  A `POST` of `photo` as its row's form, with a key of its own: its body, or the problem it answered.
  */
  put(path: string, photo: File): Promise<unknown>;
  /**
  A `DELETE`: its body, or the problem it answered.
  */
  takeOff(path: string): Promise<unknown>;
  /**
  Whether a `GET` answers an image: a photo that is not found does not.
  */
  opens(path: string): Promise<boolean>;
}

export function photosOver(transport: Transport, bearer: string): Photos {
  const authorization = `Bearer ${bearer}`;
  return {
    put: async (path, photo) => {
      const form = new FormData();
      form.set("photo", photo);
      const request = new Request(`${API_ORIGIN}${path}`, {
        method: "POST",
        headers: { authorization, "idempotency-key": newUlid() },
        body: form,
      });
      return answered(await transport(request));
    },
    takeOff: async (path) => {
      const request = new Request(`${API_ORIGIN}${path}`, {
        method: "DELETE",
        headers: { authorization },
      });
      return answered(await transport(request));
    },
    opens: async (path) => {
      const response = await transport(
        new Request(`${API_ORIGIN}${path}`, { headers: { authorization } }),
      );
      if (response.ok) {
        const { type, size } = await response.blob();
        return type.startsWith("image/") && size > 0;
      }
      if (response.status === NOT_FOUND) return false;
      await answered(response);
      return false;
    },
  };
}

/**
 * A sign-in's bearer, or the problem it answered. `address` is where it
 * comes from, as the edge says it: sign-ins are limited for each address,
 * so runners who shared one would use up each other's tries.
 */
export async function signInOver(
  transport: Transport,
  credentials: Readonly<{ email: string; password: string; address: string }>,
): Promise<string> {
  const { email, password, address } = credentials;
  const response = await transport(
    new Request(`${API_ORIGIN}/v1/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": address,
      },
      body: JSON.stringify({ email, password }),
    }),
  );
  apiSignedInSchema().parse(await answered(response.clone()));
  const bearer = response.headers.get("set-auth-token");
  if (bearer === null) throw new Error("sign-in answered no bearer");
  return bearer;
}

/**
 * What `/v1` refuses, as the DSL's refusals: a body it does not take, a
 * password that is not the account's, and an id that is not the runner's.
 * Any other problem fails the spec as itself.
 */
export function refusalOf(error: unknown): Refusal | undefined {
  if (!(error instanceof ProblemAnswered)) return undefined;
  if (error.issues.length > 0) return refused("invalid", fieldOf(error.issues));
  if (error.code === "CREDENTIALS_REFUSED") return refused("forbidden");
  if (error.code === "NOT_FOUND") return refused("not-found");
  return undefined;
}

/**
What `open` reads, or nothing when the API refuses it.
*/
export async function unlessNotFound<T>(
  open: () => Promise<T>,
): Promise<T | undefined> {
  const opened = await attempt(open, refusalOf);
  return opened.ok ? opened.value : undefined;
}
