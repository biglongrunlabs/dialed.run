import { useNavigate, useRouter } from "@tanstack/react-router";

import { openAfresh } from "../../lib/browser/open-afresh";

/**
 * Keep pressed on "Keep your account?" (ACC-9): back to the page the gate
 * turned the runner away from, or home.
 */
export function useGoBackTo(from: string | undefined): () => Promise<void> {
  const goTo = useGoTo();
  return () => goTo(from);
}

/**
 * To a path on this site when there is one, or home. It invalidates first,
 * so the next page reads the fresh gate rather than the one that sent the
 * runner here.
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
  const goTo = useGoTo();
  return {
    logOut: async () => {
      await signOut();
      await openAfresh("/");
    },
    onAccepted: () => goTo(from),
    onStale: () => router.invalidate(),
  };
}
