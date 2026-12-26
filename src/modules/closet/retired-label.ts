import { monthDayLabel } from "../../lib/dates";

/**
 * The words inside a retired piece's tag, in normal case so the accessible
 * name is "Retired Sep 12".
 *
 * **Undated when the date is unknown**: a guessed date would not be true.
 */
export function retiredLabel(
  retiredAt: number | null,
  timeZone: string | undefined,
): string {
  return retiredAt === null
    ? "Retired"
    : `Retired ${monthDayLabel(retiredAt, timeZone)}`;
}
