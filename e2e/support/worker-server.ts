import path from "node:path";
import process from "node:process";

/**
 * One app server per Playwright worker (#461, design 516): its own port,
 * local storage and Garmin stub, so no two workers write one SQLite file
 * and no test reads a row another worker's test wrote.
 *
 * Everything here follows from two numbers, the run's port and the
 * worker's place, so the config, the specs' helpers and `e2e:ci` work out
 * the same server without passing it around.
 */
export interface WorkerServer {
  /**
   * The worker's place, from 0: Playwright's `parallelIndex`, which a
   * worker started in a failed one's place keeps.
   */
  readonly index: number;
  readonly port: number;
  readonly stubPort: number;
  readonly origin: string;
  readonly home: string;
}

/**
 * From one worker's port to the next: past every worktree's own port
 * (3000 to 3299, and 4100 to 4899 for `e2e:ci`) and stub (+900).
 */
const WORKER_PORT_STEP = 5000;
const STUB_PORT_OFFSET = 900;

/**
 * A server's folder: its storage, its vars, Vite's cache, and the demo
 * accounts signed up on it. Under `node_modules`, which Vite never
 * watches, because a write in the watched tree reloads the page a test is
 * on (see `./accounts`).
 */
export function serverHome(index: number): string {
  return path.join("node_modules/.cache/dialed-e2e", String(index));
}

export function workerServer(index: number, runPort: number): WorkerServer {
  const port = runPort + index * WORKER_PORT_STEP;
  return {
    index,
    port,
    stubPort: port + STUB_PORT_OFFSET,
    origin: `http://localhost:${String(port)}`,
    home: serverHome(index),
  };
}

export function workerServers(count: number, runPort: number): WorkerServer[] {
  return Array.from({ length: count }, (_, index) =>
    workerServer(index, runPort),
  );
}

/**
 * How many workers a run has, and so how many servers it starts. This is
 * the one place the number is set; design 516 has the measurements.
 */
const CI_WORKERS = 2;
const LAPTOP_WORKERS = 3;

/**
 * `E2E_WORKERS` wins, and `E2E_WORKERS=1` is how to look for a fault with
 * nothing else running. A recording (`DEMO_SLOWMO`) and a styling capture
 * (`AUDIT_SHOTS`) take one: a second browser would cost a video its
 * frames, and a capture's specs read what the one before them seeded.
 */
export function workerCount(
  variables: Readonly<Record<string, string | undefined>>,
): number {
  const asked = variables.E2E_WORKERS ?? "";
  if (asked !== "") {
    const count = Number(asked);
    if (Number.isSafeInteger(count) && count > 0) return count;
    throw new Error(`E2E_WORKERS must be a whole number from 1, not ${asked}`);
  }
  const isRecording = Number(variables.DEMO_SLOWMO ?? 0) !== 0;
  if (isRecording || (variables.AUDIT_SHOTS ?? "") !== "") return 1;
  return variables.CI === "true" ? CI_WORKERS : LAPTOP_WORKERS;
}

/**
 * This process's place: a test worker's own, and 0 in the runner, which
 * runs no test.
 */
export function workerIndex(): number {
  return Number(process.env.TEST_PARALLEL_INDEX ?? 0);
}

/**
 * Worker `index`'s server, worked out from this worker's own `origin`.
 */
export function serverBeside(origin: string, index: number): WorkerServer {
  const ownPort = Number(new URL(origin).port);
  return workerServer(index, ownPort - workerIndex() * WORKER_PORT_STEP);
}
