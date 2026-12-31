import { expect, it } from "vitest";

import { postedLabel } from "../../src/modules/feed/posted";
import { noonZoneAt } from "../../e2e/support/noon-zone";

/**
 * The noon zone holds at every hour, so a spec that seeds a run some hours
 * back hears "hours ago" whenever the suite runs (#2549).
 */
const HOUR_S = 3600;
const MIDNIGHT_S = Date.UTC(2026, 11, 31) / 1000;

it("a run up to twelve hours back is today's, at any time of the UTC day", () => {
  for (let minute = 0; minute < 24 * 60; minute += 1) {
    const now = MIDNIGHT_S + minute * 60;
    const zone = noonZoneAt(now);
    for (const hours of [1, 3, 5, 12]) {
      const { said } = postedLabel(now - hours * HOUR_S, now, zone);
      expect(said, `${zone}, minute ${String(minute)}`).toBe(
        hours === 1 ? "1 hour ago" : `${String(hours)} hours ago`,
      );
    }
  }
});

it("read in UTC, the same run is yesterday's just after midnight", () => {
  const now = MIDNIGHT_S + 60;
  expect(postedLabel(now - 3 * HOUR_S, now, "UTC").said).toBe(
    "Yesterday, 9:01 PM",
  );
});
