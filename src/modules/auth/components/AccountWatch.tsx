import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { writeCarriedEmail } from "../../../lib/browser/carried-email";
import {
  onAccountNews,
  reloadWhenPutBack,
} from "../../../lib/browser/open-afresh";
import { isPageOf } from "../../../lib/browser/page-account";
import type { Who } from "../../../lib/browser/page-account";

/**
 * Keeps an open page with the account it was loaded for: told that the
 * account may have changed (`onAccountNews`), it asks the server who is
 * signed in, and reloads when that is somebody else, or nobody. A page the
 * browser puts back reloads without asking (`reloadWhenPutBack`).
 *
 * The address kept for log-in's email field is for pages loaded logged out,
 * so any other drops it.
 */
export function AccountWatch({
  ask,
}: Readonly<{ ask: () => Promise<Who> }>): undefined {
  const router = useRouter();
  useEffect(() => {
    const rootMatch = () => router.state.matches[0];
    if (!isPageOf(rootMatch(), {})) writeCarriedEmail(undefined);
    const check = async (): Promise<void> => {
      try {
        if (!isPageOf(rootMatch(), await ask())) globalThis.location.reload();
      } catch {
        // No answer: the page stays, and its next call to the server is
        // refused or answered on its own.
      }
    };
    const stopHearing = onAccountNews(() => {
      void check();
    });
    const stopReloading = reloadWhenPutBack();
    return () => {
      stopHearing();
      stopReloading();
    };
  }, [router, ask]);
}
