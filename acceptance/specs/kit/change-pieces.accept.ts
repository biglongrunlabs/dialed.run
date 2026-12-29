import { ok, pieceIn, ranInTeeAndShorts, spec } from "../../dsl";

/**
 * Covers: kit.change-pieces
 */
export default spec(
  "a kit on a run takes the pieces its runner changes it to, and nobody else's",
  { surfaces: ["api"] },
  async ({ runner, newRunner, expect }) => {
    const other = await newRunner();
    const gloves = await pieceIn(runner, "Wool gloves", "gloves");
    const { top, runId, kitId } = await ranInTeeAndShorts(runner, {
      distanceKm: 9,
      minutes: 50,
      startedAt: "2026-11-07T07:00:00Z",
    });

    ok(await runner.runs.changePieces(kitId, [top, gloves]));
    ok(await runner.runs.giveVerdict(kitId, 0, "shared"));
    const theirs = await pieceIn(other, "Their tee", "top");
    const refused = await other.runs.changePieces(kitId, [theirs]);

    expect(refused.ok).toBe(false);
    const kit = await runner.runs.openKit(kitId);
    expect(kit?.runId).toBe(runId);
    expect(kit?.pieceIds).toHaveLength(2);
    expect(kit?.pieceIds).toStrictEqual(expect.arrayContaining([top, gloves]));
  },
);
