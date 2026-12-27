import { describe, expect, it } from "vitest";

import { WeatherBudgetSpentError } from "../../src/modules/weather/budget";
import { WeatherUnavailableError } from "../../src/modules/weather/provider/visual-crossing";
import { sampleFailure } from "../../src/modules/weather/sample-failure";

describe("sampleFailure (#1889)", () => {
  it("takes the adapter's own code", () => {
    const error = new WeatherUnavailableError("http-429", "responded 429");
    expect(sampleFailure(error, "unexpected", 40)).toStrictEqual({
      code: "http-429",
      elapsedMs: 40,
      error: "WeatherUnavailableError",
    });
  });

  it("names a spent budget, though our own database was counting it", () => {
    expect(
      sampleFailure(new WeatherBudgetSpentError(), "storage", 1).code,
    ).toBe("budget-spent");
  });

  it("falls to the step's own meaning for an error with no code, and keeps its message out", () => {
    const error = new TypeError("near 44.98,-93.27");
    expect(sampleFailure(error, "storage", 2)).toStrictEqual({
      code: "storage",
      elapsedMs: 2,
      error: "TypeError",
    });
    expect(sampleFailure(error, "unexpected", 2).code).toBe("unexpected");
  });

  it("names what was thrown by its type when it is not an Error", () => {
    expect(sampleFailure("44.98", "storage", 3).error).toBe("string");
  });
});
