import { describe, expect, it } from "vitest";
import { z } from "zod";

import problems from "../../openapi/examples/problems.401.json";
import own from "../../openapi/examples/runs.everything.json";
import capped from "../../openapi/examples/runs.shared-and-public.json";
import {
  runCursorSchema,
  runsPageSchemas,
} from "../../src/lib/contracts/api-v1/runs";
import { problemResponse } from "../../src/modules/api/problems";

/**
 * The read API's example answers (`openapi/examples/`, #2152): made-up
 * data, each held to the schema its scope is answered through, so one
 * that no longer matches the contract fails here.
 */
describe("the example pages of runs", () => {
  it("are answers each scope's own schema takes", () => {
    const pages = runsPageSchemas();
    expect(pages.everything.parse(own)).toStrictEqual(own);
    expect(pages.shared_and_public.parse(capped)).toStrictEqual(capped);
  });

  it.each([
    ["everything", own],
    ["shared_and_public", capped],
  ])(
    "under %s show a next page, a run with no band and a Garmin run's credit",
    (_, page) => {
      expect(runCursorSchema().safeParse(page.next).success).toBe(true);
      expect(page.data.map(({ band }) => band)).toContain(
        z.null().parse(JSON.parse("null")),
      );
      expect(page.data).toContainEqual(
        expect.objectContaining({
          source: "garmin",
          device: "Garmin Forerunner 265",
        }),
      );
    },
  );
});

describe("the example 401s", () => {
  it("are what the API answers a token it refuses", async () => {
    const answered = await Promise.all(
      (["INVALID_TOKEN", "TOKEN_REVOKED", "TOKEN_EXPIRED"] as const).map(
        (code) => problemResponse(code).json(),
      ),
    );
    expect(problems).toStrictEqual(answered);
  });
});
