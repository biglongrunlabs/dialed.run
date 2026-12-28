/**
 * How precisely a place is kept (R-110): two decimal places, about 1.1 km.
 *
 * A start point is often home, and strangers can see a public entry's run, so a
 * finer point would pin a front door. It would buy nothing: the weather cache
 * keys its cells at this precision. Round **before storing and before sending**
 * to Visual Crossing.
 */
export function roundCoordinate(value: number): number {
  return Math.round(value * 100) / 100;
}
