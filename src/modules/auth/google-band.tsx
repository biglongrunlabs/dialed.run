import type { JSX, RefObject } from "react";

import { FailureBand } from "../../ui";
import type { AuthBand } from "./auth-copy";

/**
 * Every band Google's button owns, directly under it: a **control failure**,
 * not the form's, because the form above it did not fail. A fault offers Try
 * again; a refusal (`retry: false`) does not, because pressing again cannot fix
 * it.
 *
 * **Not a second `role="status"`**, though the board marks it as one: the
 * Accessibility Contract allows one status region per screen, and the page's
 * own region already speaks the band's words (`authStatus`).
 */
export function GoogleBand({
  band,
  onRetry,
  retryRef,
}: Readonly<{
  band: AuthBand;
  onRetry: () => void;
  retryRef?: RefObject<HTMLButtonElement | null> | undefined;
}>): JSX.Element {
  const isRefusal = band.retry === false;
  return (
    <FailureBand
      part="control-failure"
      state={isRefusal ? "refused" : "google-failed"}
      kicker={band.kicker}
      message={band.message}
      onRetry={isRefusal ? undefined : onRetry}
      retryRef={retryRef}
      // #1123: heard once. Google's band is drawn only while it is the
      // band the page's region says (one band at a time, R55·177, and
      // `authStatus` says Google's whenever the form's is not drawn), so
      // its words are always the region's to say.
      isHeard
    />
  );
}
