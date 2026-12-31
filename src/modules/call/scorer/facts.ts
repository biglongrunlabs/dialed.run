import { itemFlagSchema } from "../../../lib/contracts";
import type { CohortCell, PieceFact, ResultFact } from "../contract";
import type { BandCount, CallScope, PieceCount } from "./personal";
import type { EstimateAtFeel } from "./shrinkage";

/**
 * The counted facts behind a piece's score and its place in the kit. The
 * evidence lines are templates over them; no LLM is in the Call's path (design
 * 194).
 */
export interface PieceFacts {
  pieceId: string;
  /**
  The weather's band for the Call's hour; absent with no forecast.
  */
  weatherBandFloorC: number | undefined;
  counts: readonly PieceCount[];
  cell: CohortCell | undefined;
  estimate: EstimateAtFeel | undefined;
}

function pieceFacts(facts: PieceFacts): PieceFact[] {
  return facts.counts.map((count) => ({
    kind: "personal-piece",
    pieceId: facts.pieceId,
    bandFloorC: count.bandFloorC,
    weatherBandFloorC: facts.weatherBandFloorC,
    dialed: count.dialed,
    of: count.worn,
  }));
}

function flagFacts(facts: PieceFacts): PieceFact[] {
  return facts.counts.flatMap((count) =>
    itemFlagSchema()
      .options.filter((flag) => count.flags[flag] > 0)
      .map((flag) => ({
        kind: "personal-flag",
        pieceId: facts.pieceId,
        bandFloorC: count.bandFloorC,
        weatherBandFloorC: facts.weatherBandFloorC,
        flag,
        times: count.flags[flag],
      })),
  );
}

function cohortFacts({ cell, weatherBandFloorC }: PieceFacts): PieceFact[] {
  if (cell === undefined) return [];
  return [
    {
      kind: "cohort-share",
      group: cell.group,
      rung: cell.rung,
      climateZone: cell.climateZone,
      bandFloorC: cell.bandFloorC,
      weatherBandFloorC,
      groupRunners: cell.groupRunners,
      bandRunners: cell.bandRunners,
    },
  ];
}

function estimateFacts(facts: PieceFacts): PieceFact[] {
  if (facts.estimate === undefined) return [];
  return [
    { kind: "estimate", pieceId: facts.pieceId, range: facts.estimate.range },
  ];
}

/**
 * A piece's evidence, in a fixed order. Every fact here is about the piece or
 * its group; the band's own record is the result's (`resultEvidence`).
 *
 * With a forecast every count is in the Call's band, so each fact that names a
 * band carries the Call's weather band beside it.
 */
export function evidenceFor(facts: PieceFacts): PieceFact[] {
  return [
    ...pieceFacts(facts),
    ...flagFacts(facts),
    ...cohortFacts(facts),
    ...estimateFacts(facts),
  ];
}

/**
 * The Call's band both ways: the scope the engine counts in, and the
 * weather's band, which is named on the result and its facts and counted
 * in nowhere.
 */
export interface NamedScope {
  scope: CallScope;
  /**
  `bandFloorC` of the hour's feel as forecast, before effort.
  */
  weatherBandFloorC: number;
}

/**
 * The Call's own evidence: the runner's verdicts in its band and class,
 * once, zeros included, since "none of your runs here" is itself a
 * counted fact. With no forecast there is no band, and so no fact.
 */
export function resultEvidence(
  named: NamedScope | undefined,
  band: BandCount,
): ResultFact[] {
  if (named === undefined) return [];
  return [
    {
      kind: "personal-band",
      bandFloorC: named.scope.bandFloorC,
      weatherBandFloorC: named.weatherBandFloorC,
      cold: band.cold,
      dialed: band.dialed,
      warm: band.warm,
    },
  ];
}
