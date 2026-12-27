/**
 * Why one step of fetching a run's hours failed, in words a log may carry
 * (#1889): a code, how long the step ran, and the error's name. Never its
 * message, which can hold what a log must not: a database error quotes the
 * statement's values, and those are a run's place.
 */
import { WeatherBudgetSpentError } from "./budget";
import {
  WeatherUnavailableError,
  type UpstreamFailureCode,
} from "./provider/visual-crossing";

/**
 * `storage` is our own database (the cache, or the budget's count).
 * `unexpected` is an error from the provider's step that the adapter did
 * not name, which is a bug in it.
 */
export type SampleFailureCode =
  UpstreamFailureCode | "budget-spent" | "storage" | "unexpected";

export interface SampleFailure {
  readonly code: SampleFailureCode;
  readonly elapsedMs: number;
  /**
  The error's name, which tells two of one code apart.
  */
  readonly error: string;
}

/**
 * What to log for an error a step threw after `elapsedMs`. `otherwise` is
 * what an error that names no code of its own means at that step.
 */
export function sampleFailure(
  error: unknown,
  otherwise: "storage" | "unexpected",
  elapsedMs: number,
): SampleFailure {
  return {
    code: codeOf(error) ?? otherwise,
    elapsedMs,
    error: error instanceof Error ? error.name : typeof error,
  };
}

function codeOf(error: unknown): SampleFailureCode | undefined {
  if (error instanceof WeatherBudgetSpentError) return "budget-spent";
  return error instanceof WeatherUnavailableError ? error.code : undefined;
}
