/**
 * The half of `npm run e2e:ci` that is not shell (#877): reads CI's `e2e`
 * job, chooses a free port, and writes the plan `scripts/e2e-ci.sh` runs.
 *
 *   tsx scripts/e2e-ci-plan.ts [--update-snapshots] <plan directory>
 *
 * The directory gets `port`, `legs` (one per line), and per leg one file per
 * step, in CI's order: `NN.sh` to run (its first line is `# <label>`), or
 * `NN.skip` holding `<label>\t<why>`. The decisions are in
 * `scripts/e2e-ci/ci-e2e.ts`.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";

import { workerCount, workerServers } from "../e2e/support/worker-server";
import {
  planLeg,
  readE2eJob,
  scriptText,
  updatingSnapshots,
} from "./e2e-ci/ci-e2e";

/**
 * App ports to try: clear of 3000–3999, where lane ports sit, and so are
 * the stub's and the other workers', which follow from it
 * (`e2e/support/worker-server.ts`).
 */
const FIRST_PORT = 4100;
const PORTS_TO_TRY = 800;

/**
Whether a server could listen on `port` at `host`, or at every address.
*/
function canListen(port: number, host?: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => {
      resolve(false);
    });
    server.listen(port, host, () => {
      server.close(() => {
        resolve(true);
      });
    });
  });
}

/**
 * Asked both ways: on a Mac, listening at every address succeeds while
 * another server holds the port on 127.0.0.1 alone, as the stub does.
 */
async function isFree(port: number): Promise<boolean> {
  return (await canListen(port)) && (await canListen(port, "127.0.0.1"));
}

/**
 * Whether every server a run on `port` starts, as CI starts them, would
 * find its own port and its stub's free.
 */
async function areAllFree(port: number): Promise<boolean> {
  const servers = workerServers(
    workerCount({ ...process.env, CI: "true" }),
    port,
  );
  for (const server of servers) {
    if (!(await isFree(server.port)) || !(await isFree(server.stubPort))) {
      return false;
    }
  }
  return true;
}

async function freePort(): Promise<number> {
  const start = FIRST_PORT + (process.pid % PORTS_TO_TRY);
  for (let offset = 0; offset < PORTS_TO_TRY; offset += 1) {
    const port = FIRST_PORT + ((start - FIRST_PORT + offset) % PORTS_TO_TRY);
    if (await areAllFree(port)) return port;
  }
  throw new Error(
    `no free set of ports between ${String(FIRST_PORT)} and ${String(FIRST_PORT + PORTS_TO_TRY)}`,
  );
}

const UPDATE_FLAG = "--update-snapshots";
const options = process.argv.slice(2);
const isUpdating = options.includes(UPDATE_FLAG);
const directory = options.find((option) => option !== UPDATE_FLAG);
if (directory === undefined) {
  throw new Error(
    "usage: tsx scripts/e2e-ci-plan.ts [--update-snapshots] <plan directory>",
  );
}

const job = readE2eJob(readFileSync(".github/workflows/ci.yml", "utf8"));
const port = await freePort();
writeFileSync(path.join(directory, "port"), `${String(port)}\n`);
writeFileSync(path.join(directory, "legs"), `${job.legs.join("\n")}\n`);
for (const leg of job.legs) {
  const legDirectory = path.join(directory, leg);
  mkdirSync(legDirectory, { recursive: true });
  const planned = planLeg(job, leg, port);
  const steps = isUpdating ? updatingSnapshots(planned) : planned;
  for (const [index, step] of steps.entries()) {
    const file = path.join(legDirectory, String(index + 1).padStart(2, "0"));
    if (step.kind === "skip") {
      writeFileSync(`${file}.skip`, `${step.label}\t${step.reason}\n`);
    } else {
      writeFileSync(`${file}.sh`, `# ${step.label}\n${scriptText(step)}`);
    }
  }
}
