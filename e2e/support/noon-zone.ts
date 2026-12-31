/**
 * A zone where it is between noon and one o'clock at `epochSeconds`, for a
 * runner whose runs were seeded up to twelve hours before it. They all fall
 * on that day there, so each reads "Nm ago" or "Nh ago" whenever the suite
 * runs (#1456, #2549: read in UTC, a run seeded before midnight and read
 * after it is heard as "Yesterday" and a clock).
 * The `Etc/GMT` zones count hours west of Greenwich as positive.
 */
export function noonZoneAt(epochSeconds: number): string {
  const hoursToNoon = 12 - new Date(epochSeconds * 1000).getUTCHours();
  if (hoursToNoon === 0) return "Etc/GMT";
  return hoursToNoon > 0
    ? `Etc/GMT-${String(hoursToNoon)}`
    : `Etc/GMT+${String(-hoursToNoon)}`;
}
