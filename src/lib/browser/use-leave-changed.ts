import { useNavigate, useRouter } from "@tanstack/react-router";
import type { UseNavigateResult } from "@tanstack/react-router";

/**
 * `useNavigate`, for leaving a page whose change made other pages out of
 * date: a delete, or a saved edit (#2546). The router keeps each page's data
 * and draws it at once on the next visit, reading again behind it, so the
 * closet would show a deleted piece until its answer came, and Edit would
 * fill its form with the values from before the save and keep them.
 *
 * The kept pages are dropped twice: before going, so the next page waits for
 * a fresh read, and once there, since the page just left is kept as it was.
 *
 * `router.invalidate()` is not enough: a kept page marked out of date is
 * still drawn first.
 */
export function useLeaveChanged(): UseNavigateResult<string> {
  const router = useRouter();
  const navigate = useNavigate();
  return async (options) => {
    router.clearCache();
    await navigate(options);
    router.clearCache();
  };
}
