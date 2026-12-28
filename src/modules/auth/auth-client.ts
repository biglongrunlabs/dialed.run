/**
 * Better Auth's browser client, which `./credentials` wraps for the pages. Not
 * exported from index.ts, whose server auth instance must never reach a
 * client bundle.
 */
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();
