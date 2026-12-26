import type { ThemeChoice } from "../../lib/contracts";

/**
 * The root's answer about who is signed in, with their theme: every sign-in
 * and sign-out already invalidates it, so the theme needs no loader of its own.
 * Signed out it is always `system`.
 *
 * Not in `theme.ts`: the root route imports it, so it is in the client bundle
 * and may import nothing that runs.
 */
export function withOwnTheme<T extends { signedIn: boolean }>(
  ask: () => Promise<T>,
  askTheme: () => Promise<ThemeChoice>,
): () => Promise<T & { theme: ThemeChoice }> {
  return async () => {
    const who = await ask();
    return { ...who, theme: who.signedIn ? await askTheme() : "system" };
  };
}
