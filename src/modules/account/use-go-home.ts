import { useNavigate, useRouter } from "@tanstack/react-router";

/**
 * Home, once the runner has logged out of the terms prompt. As `useGoTo`, it
 * invalidates first, so the next page reads the fresh gate rather than the one
 * that sent them here.
 */
export function useGoHome(): () => Promise<void> {
  const goTo = useGoTo();
  return () => goTo(undefined);
}

/**
 * Keep pressed on "Keep your account?" (ACC-9): back to the page the gate
 * turned the runner away from, or home.
 */
export function useGoBackTo(from: string | undefined): () => Promise<void> {
  const goTo = useGoTo();
  return () => goTo(from);
}

/**
 * `useGoHome`, to a path on this site when there is one: invalidated
 * first, for the same reason.
 */
function useGoTo(): (href: string | undefined) => Promise<void> {
  const router = useRouter();
  const navigate = useNavigate();
  return async (href = "/") => {
    await router.invalidate();
    await navigate({ href });
  };
}

/**
 * The terms prompt's three ways on (ACC-6). `from` is where a stale tab's
 * refused call left the runner (D-96). `signOut` is the route's to hand in:
 * it is not on `auth`'s barrel.
 */
export function useTermsPromptWiring(
  signOut: () => Promise<unknown>,
  from: string | undefined,
): {
  logOut: () => Promise<void>;
  onAccepted: () => Promise<void>;
  onStale: () => Promise<void>;
} {
  const router = useRouter();
  const goHome = useGoHome();
  const goTo = useGoTo();
  return {
    logOut: async () => {
      await signOut();
      await goHome();
    },
    onAccepted: () => goTo(from),
    onStale: () => router.invalidate(),
  };
}
