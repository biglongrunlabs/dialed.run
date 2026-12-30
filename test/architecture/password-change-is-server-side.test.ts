import { describe, expect, it } from "vitest";

import { env } from "../../src/env";
import { CHANGE_PASSWORD_PATH } from "../../src/modules/auth/breached-password";
import { auth } from "../../src/modules/auth/instance";

/**
 * The live half of "Change password goes through the server" (register
 * R-124, D-98): `routes/api/auth/$.ts` forwards Better Auth's own endpoint
 * like any other, so the wired instance must answer it as missing. The
 * half about what `src/` calls, and why, is
 * `password-change-is-server-side.node.test.ts`.
 */
describe("Change password is the server's (R-124)", () => {
  it("answers Better Auth's endpoint as missing on the wired instance", async () => {
    const origin = env.BETTER_AUTH_URL ?? "http://localhost";
    const response = await auth.handler(
      new Request(`${origin}/api/auth${CHANGE_PASSWORD_PATH}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
        },
        body: JSON.stringify({ currentPassword: "a", newPassword: "b" }),
      }),
    );
    expect(response.status).toBe(404);
  });
});
