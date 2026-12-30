import { vi } from "vitest";

import { env } from "../../src/env";
import { isWriteStatement } from "../../src/lib/sql/d1-session";
import { sentAfter, statementBehind } from "../before-write-batch";

/**
 * The interleaving harness (#1595, design 502): runs one writer of a table
 * in the gap between another's read and its write, and says whether what is
 * left is what running them one after the other leaves.
 *
 * A gap is the moment before a write reaches D1. A writer that sends three
 * writes has three, and the other writer is tried in each.
 */

/**
 * One operation that writes the table under test, on the world its start
 * made: what its caller's page or message held was read there, so a late
 * press is `prepare` first and the returned function later.
 */
export interface Writer<World> {
  readonly name: string;
  /**
   * The press as the app runs it: whatever gate its server function or
   * consumer asks first is asked here too. A hit from a state the gate
   * refuses is the test's and not the app's.
   */
  readonly prepare: (world: World) => Promise<() => Promise<unknown>>;
}

export interface Bench<World> {
  /**
  Empties what the last run left and seeds one start.
  */
  readonly reset: () => Promise<World>;
  /**
  Everything the writers may leave behind, as text, with nothing in it
  that differs from one run to the next.
  */
  readonly stateOf: (world: World) => Promise<string>;
}

export interface Miss {
  /**
  Which write of the first writer's the second ran before, from 1.
  */
  readonly gap: number;
  readonly left: string;
  /**
  What it could have left.
  */
  readonly allowed: readonly string[];
}

interface Outcome {
  /**
  How many gaps the first writer has from this start: none, and nothing
  was tried.
  */
  readonly gaps: number;
  readonly misses: readonly Miss[];
}

/**
 * A refusal is an answer, not a failure: "This changed since the page
 * loaded." is what a guard says when it works, and a sign-in gate turns
 * away a runner who is signed out, leaving or gone. So is a press on a run,
 * a kit or a garment that has gone. Any other error is the test's to report.
 */
const REFUSED = new RegExp(
  [
    String.raw`changed since the page loaded\.$`,
    "^signed in to an account that is gone$",
    String.raw`^Sign in required\.$`,
    String.raw`^This account is set to be deleted\.$`,
    "^(?:run|entry) not found$",
    "^picker may only use the user's own items$",
    "^a kit may take only the runner's own pieces still in the closet$",
  ].join("|"),
  "u",
);

export async function didLand(act: () => Promise<unknown>): Promise<boolean> {
  try {
    await act();
    return true;
  } catch (error) {
    if (!(error instanceof Error) || !REFUSED.test(error.message)) throw error;
    return false;
  }
}

/**
 * `act` a second later than the writer it runs beside: two presses at one
 * instant would share the dates and keys that tell them apart. The caller
 * holds the clock (`vi.useFakeTimers`).
 */
async function aSecondLater<T>(act: () => Promise<T>): Promise<T> {
  const now = Date.now();
  vi.setSystemTime(now + 1000);
  try {
    return await act();
  } finally {
    vi.setSystemTime(now);
  }
}

/**
 * Runs `act` just before the `nth` write from now, single or batched,
 * reaches D1. `act`'s own statements are let through uncounted. Answers how
 * many writes were sent, and puts the binding back.
 */
async function writesSent(
  nth: number,
  act: () => Promise<unknown>,
  during: () => Promise<unknown>,
): Promise<number> {
  const binding = env.DIALED_CORE;
  const prepare = binding.prepare.bind(binding);
  const batch = binding.batch.bind(binding);
  let sent = 0;
  let isActing = false;

  async function beforeWrite(): Promise<void> {
    if (isActing) return;
    sent += 1;
    if (sent !== nth) return;
    isActing = true;
    try {
      await act();
    } finally {
      isActing = false;
    }
  }

  // Only a write is handed on gated, so a batch with a gated statement in
  // it is a batch that writes.
  const prepared = vi.spyOn(binding, "prepare").mockImplementation((query) => {
    const statement = prepare(query);
    return isWriteStatement(query)
      ? sentAfter(statement, beforeWrite)
      : statement;
  });
  const batched = vi
    .spyOn(binding, "batch")
    .mockImplementation(async (statements) => {
      const writes = statements.map((statement) => statementBehind(statement));
      if (writes.some((write) => write !== undefined)) await beforeWrite();
      return batch(statements.map((statement, at) => writes[at] ?? statement));
    });
  try {
    await during();
  } finally {
    prepared.mockRestore();
    batched.mockRestore();
  }
  return sent;
}

/**
How many gaps `during` has: none, and no pair it goes first in is tried.
*/
export async function gapsIn(during: () => Promise<unknown>): Promise<number> {
  return writesSent(0, () => Promise.resolve(), during);
}

/**
 * `second` in each of `first`'s gaps, held to what the two may leave: what
 * either order leaves, run one after the other; or, when one of them was
 * refused in the gap, what the other leaves alone, since a refusal writes
 * nothing. Both have read their page before either writes, in every run.
 */
export async function interleave<World>(
  bench: Bench<World>,
  first: Writer<World>,
  second: Writer<World>,
): Promise<Outcome> {
  async function run(
    order: (
      didFirst: () => Promise<boolean>,
      didSecond: () => Promise<boolean>,
    ) => Promise<unknown>,
  ): Promise<string> {
    const world = await bench.reset();
    const one = await first.prepare(world);
    const other = await second.prepare(world);
    await order(
      () => didLand(one),
      () => aSecondLater(() => didLand(other)),
    );
    return bench.stateOf(world);
  }

  const serial = [
    await run(async (one, other) => {
      await one();
      await other();
    }),
    await run(async (one, other) => {
      await other();
      await one();
    }),
  ];
  const misses: Miss[] = [];
  for (let gap = 1; ; gap += 1) {
    const refused = new Set<Writer<World>>();
    const reached = new Set<number>();
    const left = await run(async (one, other) => {
      const sent = await writesSent(
        gap,
        async () => {
          if (!(await other())) refused.add(second);
        },
        async () => {
          if (!(await one())) refused.add(first);
        },
      );
      if (sent >= gap) reached.add(gap);
    });
    if (!reached.has(gap)) return { gaps: gap - 1, misses };
    const allowed = [...serial];
    if (refused.has(first)) allowed.push(await run((_one, other) => other()));
    if (refused.has(second)) allowed.push(await run((one) => one()));
    if (!allowed.includes(left)) misses.push({ gap, left, allowed });
  }
}
