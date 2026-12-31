/**
 * A stand-in for Garmin's Personal API, for the Garmin demo (plan 160,
 * step 9). Playwright starts it beside the app's server, and that
 * server's `GARMIN_API_ORIGIN` points the app's own client at it. It
 * answers three more services the same way, each through a setting of its
 * own (`stub-origin.ts`): Turnstile's siteverify (#1501,
 * `e2e/support/siteverify-stub.ts`), Strava's revoke and the
 * breached-password range (#2438, `e2e/support/outside-stubs.ts`).
 *
 * It keeps the list of real sites the app's server refused to ask, too
 * (`e2e/support/refusals.ts`).
 *
 * It listens on this machine's own address only, and logs nothing of what
 * it is sent.
 *
 * Every answer is synthetic: the list in the shape the client's zod
 * schema reads, and each download a zip of a FIT file built by the unit
 * tests' own helpers. Nothing recorded from a real account is used or
 * committed. `npm run garmin:check` is what checks these shapes against
 * the real API.
 *
 * The runs are dated from when the server starts, so A1 always reads
 * them as recent.
 */
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import process from "node:process";

import { refusedPath } from "../../src/lib/outbound";
import { RANGE_PATH } from "../../src/modules/auth/breached-password";
import { SITEVERIFY_PATH } from "../../src/modules/ops/edge/siteverify";
import { GARMIN_PATHS } from "../../src/modules/runs/garmin/api";
import { STRAVA_PATHS } from "../../src/modules/runs/strava/addresses";
import { fitFile } from "../../test/runs/fit-file";
import { zipOf } from "../../test/runs/zip-file";
import { answerRange, answerStravaRevoke } from "../support/outside-stubs";
import { refusalList } from "../support/refusals";
import { answerSiteverify } from "../support/siteverify-stub";
import { GARMIN_STUB_RUNS, stubSummaryOf } from "./stub-runs";

/**
Playwright picks the port (`stub-origin.ts`) and passes it here.
*/
const port = Number(process.env.GARMIN_STUB_PORT);
if (!Number.isSafeInteger(port) || port <= 0) {
  throw new Error("GARMIN_STUB_PORT must name the port to listen on");
}

const TOKEN = "e2e.stub.token";

const answerRefused = refusalList();

const startedAt = Date.now();

const runs = GARMIN_STUB_RUNS.map((run) => ({
  ...run,
  start: startedAt - run.daysAgo * 86_400_000,
}));

const summaries = runs.map((run) => stubSummaryOf(run, run.start));

async function download(activityId: number): Promise<ArrayBuffer | undefined> {
  const run = runs.find((candidate) => candidate.activityId === activityId);
  if (run === undefined) return undefined;
  const start = new Date(run.start);
  return zipOf(
    fitFile({
      startTime: start,
      timestamp: new Date(run.start + run.durationS * 1000),
      totalElapsedTime: run.durationS,
      totalTimerTime: run.durationS,
      totalDistance: run.distanceM,
      ...(run.workoutRpe !== undefined && { workoutRpe: run.workoutRpe }),
    }),
  );
}

/**
 * What is not Garmin's, so needs no Garmin token: the health check and the
 * other stand-ins. `false` when the request is none of them.
 */
function didAnswerWithoutToken(
  pathname: string,
  request: IncomingMessage,
  response: ServerResponse,
): boolean {
  if (pathname === "/health") {
    response.end("ok");
    return true;
  }
  if (pathname === refusedPath()) {
    void answerRefused(request, response);
    return true;
  }
  // Turnstile's siteverify too (#1501).
  if (pathname === SITEVERIFY_PATH && request.method === "POST") {
    void answerSiteverify(request, response);
    return true;
  }
  if (pathname === STRAVA_PATHS.revoke && request.method === "POST") {
    void answerStravaRevoke(request, response);
    return true;
  }
  if (pathname.startsWith(RANGE_PATH) && request.method === "GET") {
    answerRange(pathname.slice(RANGE_PATH.length), response);
    return true;
  }
  return false;
}

const server = createServer((request, response) => {
  // Only the path is read; the base is never fetched.
  const url = new URL(request.url ?? "/", "https://stub.invalid");

  if (didAnswerWithoutToken(url.pathname, request, response)) return;
  const authorization = request.headers.authorization ?? "";
  if (url.pathname === GARMIN_PATHS.token && request.method === "POST") {
    if (!authorization.startsWith("ApiKey ")) {
      response.writeHead(401).end();
      return;
    }
    response.end(TOKEN);
    return;
  }
  if (authorization !== `Bearer ${TOKEN}`) {
    response.writeHead(401).end();
    return;
  }
  if (url.pathname === GARMIN_PATHS.list) {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(summaries));
    return;
  }
  if (url.pathname.startsWith(GARMIN_PATHS.download)) {
    const id = Number(url.pathname.slice(GARMIN_PATHS.download.length));
    void download(id).then((zip) => {
      if (zip === undefined) {
        response.writeHead(404).end();
        return;
      }
      response.setHeader("content-type", "application/zip");
      response.end(Buffer.from(zip));
    });
    return;
  }
  response.writeHead(404).end();
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Garmin stub on ${String(port)}`);
});

process.on("SIGTERM", () => {
  server.close();
});
