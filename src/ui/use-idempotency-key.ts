import { useCallback, useRef, useState } from "react";

import { newUlid } from "../lib/ids";

/**
 * One key per composed submission (law 8b): minted when the form mounts and
 * carried by every retry, so the server can tell a double-click or a replayed
 * POST from a deliberate second save.
 *
 * Call `rotate()` after the await that succeeded, never in a `finally`: a
 * failed submit has to keep its key, or the retry is a new request.
 */
export function useIdempotencyKey(): {
  idempotencyKey: string;
  rotate: () => void;
} {
  const [idempotencyKey, setKey] = useState(() => newUlid());
  // Equivalent: the replacement for `[]` is a constant array, just as stable.
  // Stryker disable ArrayDeclaration
  const rotate = useCallback(() => {
    setKey(newUlid());
  }, []);
  // Stryker restore ArrayDeclaration
  return { idempotencyKey, rotate };
}

/**
 * One key a file picked (law 8b; #1407, design 325): the same file sends
 * the same key, so Try again resends it, and a file picked after it sends
 * its own. Kept per file rather than rotated, since a pick after a refusal
 * uploads at once, before a rotated key would render.
 */
export function useKeyPerFile(): (file: File) => string {
  const keys = useRef(new WeakMap<File, string>());
  return (file) => {
    const known = keys.current.get(file);
    if (known !== undefined) return known;
    const minted = newUlid();
    keys.current.set(file, minted);
    return minted;
  };
}
