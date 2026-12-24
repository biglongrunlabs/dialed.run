import { ok, ranInTeeAndShorts, spec } from "../../dsl";

/**
 * Covers: verdict.on-the-run
 */
export default spec(
  "a verdict on a kit is its run's, and counts on every piece worn",
  { surfaces: ["api"] },
  async ({ runner, expect }) => {
    const { top, shorts, runId, kitId } = await ranInTeeAndShorts(runner, {
      distanceKm: 12,
      minutes: 60,
      startedAt: "2026-11-03T07:15:00Z",
    });

    ok(await runner.runs.giveVerdict(kitId, -1, "private"));

    expect(await runner.runs.history()).toStrictEqual([
      expect.objectContaining({ runId, verdict: -1 }),
    ]);
    expect(await runner.closet.pieces()).toStrictEqual(
      expect.arrayContaining([
        expect.objectContaining({ pieceId: top, runCount: 1 }),
        expect.objectContaining({ pieceId: shorts, runCount: 1 }),
      ]),
    );
  },
);
