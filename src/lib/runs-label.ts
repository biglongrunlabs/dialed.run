import { counted } from "./counted";

/**
 * "1 run", "38 runs". In `lib` because both the closet and the feed say it,
 * and neither may reach into the other.
 */
export function runsLabel(count: number): string {
  return counted(count, "run", "runs");
}
