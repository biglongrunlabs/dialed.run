import type { ReactNode } from "react";

/**
 * A screen shown between picking a photo and uploading it: W3's blur
 * (`modules/safety/blur/components/PhotoBlur`).
 *
 * `onReady` gets the bytes to send, which are not the picked file's, and only
 * once the runner presses "Use this photo". On `cancel` the host keeps
 * nothing, and a photo already on the form stays. `announce` writes to the
 * screen's one `role="status"` region (Accessibility Contract rule 08), so
 * the step mounts none of its own.
 *
 * `note` is a sentence of the host's the runner should read before they
 * press it: who will see the photo (Round 74 · 441).
 *
 * A render slot, not a component import: a feature module may not deep-import
 * `modules/safety`, and its barrel reaches D1. The route hands the step in.
 */
export type PhotoStep = (
  file: File,
  onReady: (ready: File) => void,
  announce: (sentence: string) => void,
  cancel: () => void,
  note?: string,
) => ReactNode;
