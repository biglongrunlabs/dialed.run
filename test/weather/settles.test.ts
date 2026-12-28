import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { weatherObservations } from "../../src/db/schema-weather";
import { env } from "../../src/env";
import { nowSeconds } from "../../src/lib/now";
import { settlesAt } from "../../src/modules/weather/settles";
import { SETTLED_AGO } from "../feed/helpers";
import { insertObservation } from "../weather-rows";

const HOUR = 3600;
const READING = {
  latR: 44.98,
  lngR: -93.27,
  tempC: 5,
  feelsLikeC: 2,
  humidity: 88,
  windKph: 14,
  precipMm: 0,
  condition: "overcast",
} as const;

const weather = () => drizzle(env.DIALED_WEATHER);

describe("settlesAt (D-156)", () => {
  it("is two hours after the hour ends", () => {
    // Hour 10 runs from 10:00 to 11:00.
    expect(settlesAt(10)).toBe(13 * HOUR);
  });

  it("is what the feed's tests seed by", () => {
    expect(SETTLED_AGO).toBe(settlesAt(0));
  });
});

/**
 * The tests' builder of cache rows (#1363) keeps the writer's rule: what
 * it seeds is a row `attach` could have written by then.
 */
describe("insertObservation", () => {
  beforeEach(async () => {
    await weather().delete(weatherObservations);
  });

  it("refuses an hour a second before it settles, and writes nothing", async () => {
    const row = { ...READING, hourBucket: 10 };
    expect(() => insertObservation(weather(), row, 13 * HOUR - 1)).toThrow(
      /No production writer can have cached hour 10/u,
    );
    expect(await weather().select().from(weatherObservations)).toHaveLength(0);
  });

  it("stores a settled hour as the writer does: the provider's, fetched now", async () => {
    await insertObservation(
      weather(),
      { ...READING, hourBucket: 10 },
      13 * HOUR,
    );
    expect(await weather().select().from(weatherObservations)).toMatchObject([
      {
        ...READING,
        hourBucket: 10,
        source: "visualcrossing",
        fetchedAt: 13 * HOUR,
      },
    ]);
  });

  it("holds a row to the real clock unless it is handed one", () => {
    const hourBucket = Math.floor(nowSeconds() / HOUR);
    expect(() =>
      insertObservation(weather(), { ...READING, hourBucket }),
    ).toThrow(/Seed an earlier hour/u);
  });
});
