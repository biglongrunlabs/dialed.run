import { readFileSync } from "node:fs";
import path from "node:path";

import { defineConfig } from "@playwright/test";

import { writeServerVariables } from "./e2e/garmin/stub-origin";
import { SERVER_ORIGIN_VARIABLE } from "./e2e/support/server-origin";
import {
  workerCount,
  workerIndex,
  workerServer,
  workerServers,
  type WorkerServer,
} from "./e2e/support/worker-server";

/** `.git`'s text when it is a file (a worktree's pointer to its gitdir),
 *  or `undefined` when it is the gitdir itself. Read, not checked first:
 *  reading a folder fails with EISDIR, which is the answer. */
function gitPointerFile(dotGit: string): string | undefined {
  try {
    return readFileSync(dotGit, "utf8");
  } catch (error: unknown) {
    if (error instanceof Error && "code" in error && error.code === "EISDIR") {
      return undefined;
    }
    throw error;
  }
}

/** The checked-out branch, read from git's own files rather than the `git`
 *  binary (shelling out to a PATH lookup trips sonarjs/no-os-command-from-path).
 *  In a worktree `.git` is a file pointing at the real gitdir, so both plain
 *  checkouts and lane worktrees resolve. */
function currentBranch(): string | undefined {
  try {
    let gitDir = path.join(process.cwd(), ".git");
    const pointerFile = gitPointerFile(gitDir);
    if (pointerFile !== undefined) {
      const pointer = /^gitdir: (?<dir>.+)$/mu.exec(pointerFile)?.groups?.dir;
      if (pointer === undefined) return undefined;
      gitDir = path.resolve(path.dirname(gitDir), pointer.trim());
    }
    const head = readFileSync(path.join(gitDir, "HEAD"), "utf8").trim();
    return /^ref: refs\/heads\/(?<branch>.+)$/u.exec(head)?.groups?.branch;
  } catch {
    // Not a git checkout, or HEAD is unreadable — the caller falls back.
    return undefined;
  }
}

/** Lane worktrees run concurrently (docs/workflow.md §Fan-out). A shared port
 *  plus `reuseExistingServer` silently pointed one lane's tests at another
 *  lane's dev server, so each worktree gets its own: an explicit
 *  DIALED_E2E_PORT wins, else `lane/<N>-*` maps to 3000+N, else 3000 — which
 *  covers CI and any non-lane branch. */
function resolvePort(): number {
  const explicit = process.env.DIALED_E2E_PORT;
  if (explicit !== undefined && explicit !== "") return Number(explicit);

  const branch = currentBranch() ?? path.basename(process.cwd());
  const lane = /^(?:lane\/|dialed-)(?<number>\d+)(?:-|$)/u.exec(branch)?.groups
    ?.number;
  return lane === undefined ? 3000 : 3000 + Number(lane);
}

const runPort = resolvePort();
const workers = workerCount(process.env);

/**
 * This process's own server. Each test process loads this file, so
 * `baseURL` below, and the origin the specs' seeds and reads go to
 * (#2437), are its worker's.
 */
const own = workerServer(workerIndex(), runPort);
if (own.index >= workers) {
  throw new Error(
    `worker ${String(own.index)} has no server: ${String(workers)} were started. Set E2E_WORKERS, not --workers, for more.`,
  );
}
process.env[SERVER_ORIGIN_VARIABLE] = own.origin;

/**
 * What the suite drives. The dev server by default, which is what a lane
 * iterates against. `E2E_SERVER=preview` serves the production build
 * instead: the Worker bundle `npm run build` wrote, run by workerd. Dev
 * never runs that bundle, so a dependency update that breaks the build's
 * server rendering but not dev's is invisible to the default run, and
 * CI's `e2e (build)` job exists to see it (design 156). It serves `dist/`,
 * so build first.
 */
const server = process.env.E2E_SERVER === "preview" ? "preview" : "dev";
/**
 * Milliseconds of pacing between demo actions, and the switch that decides
 * whether a video is recorded at all. 0 (the default, and what CI gets)
 * means full speed and no video. `npm run demo` sets it.
 */
const demoSlowMo = Number(process.env.DEMO_SLOWMO ?? 0);

/**
 * A recorded project's options at one size: the viewport and the video
 * together, so the page fills the frame, at the `demo` project's pacing.
 */
function recordedAt(size: { width: number; height: number }) {
  return {
    viewport: size,
    reducedMotion: "no-preference" as const,
    launchOptions: { slowMo: demoSlowMo },
    video: demoSlowMo ? { mode: "on" as const, size } : ("off" as const),
  };
}

/**
 * The product walkthroughs (design 180, step 5): the committed, narrated
 * stories, recorded at both widths. CI runs them at the desk as
 * assertions; the phone run exists only while recording, so CI pays once
 * per story and the two never write the same transcript (the template
 * below keys on the file).
 */
const WALKTHROUGHS = "walkthroughs/*.walkthrough.spec.ts";
const walkthroughProjects = [
  {
    name: "walkthrough",
    testMatch: WALKTHROUGHS,
    use: recordedAt({ width: 1280, height: 720 }),
  },
  ...(demoSlowMo
    ? [
        {
          name: "walkthrough-phone",
          testMatch: WALKTHROUGHS,
          use: recordedAt({ width: 390, height: 844 }),
        },
      ]
    : []),
];

/**
 * The styling audit's own specs (design 205): dense seeded data and the
 * states the suite does not reach, shot by the a11y fixture's
 * `auditShot` hook. They exist only for a capture, so the project exists
 * only while `AUDIT_SHOTS` names the folder the shots go to; CI, which
 * never sets it, never sees them. The skill `styling-audit` has the run.
 *
 * One project per width, each shooting only its own: resizing a page
 * across a breakpoint can remount what the spec had reached (#705).
 */
const AUDIT_SPECS = "audit/**/*.audit.spec.ts";
const isCapturing = (process.env.AUDIT_SHOTS ?? "") !== "";
const auditProjects = isCapturing
  ? [
      { name: "audit-desk", size: { width: 1280, height: 800 } },
      { name: "audit-tablet", size: { width: 900, height: 1100 } },
      { name: "audit-phone", size: { width: 390, height: 844 } },
    ].map(({ name, size }) => ({
      name,
      testMatch: AUDIT_SPECS,
      use: { viewport: size },
    }))
  : [];

/**
 * The CSP in WebKit (#849 item 3, design 366; owner, 2026-12-10): Safari
 * reads a policy on its own terms, and MediaPipe's `'wasm-unsafe-eval'`
 * is where it would differ. A small spec, on the build only
 * (`E2E_SERVER=preview`), since that is what ships; CI installs WebKit
 * beside Chromium for it. The Chromium projects never see these specs.
 * The face blur's detector spec runs in both engines: it checks that
 * MediaPipe ran under the policy, on the page, with no worker.
 */
const WEBKIT_SPECS = "**/*.webkit.spec.ts";
const DETECTOR_SPEC = "**/csp/detector.spec.ts";
const webkitProjects =
  server === "preview"
    ? [
        {
          name: "webkit",
          testMatch: [WEBKIT_SPECS, DETECTOR_SPEC],
          dependencies: ["demo-setup"],
          use: { browserName: "webkit" as const },
        },
      ]
    : [];

/**
 * The app's server for one worker, started by `e2e/support/serve.sh` on a
 * copy of the local databases.
 */
function appServer(each: WorkerServer) {
  return {
    command: `sh e2e/support/serve.sh ${server}${isCapturing ? " keep" : ""}`,
    // VITE_DEVTOOLS=off keeps the floating devtools button out of demo
    // recordings (it covers the tab bar's last item at 1280×720).
    env: {
      PORT: String(each.port),
      E2E_SERVER_HOME: each.home,
      CLOUDFLARE_ENV: writeServerVariables(server, each),
      VITE_DEVTOOLS: "off",
      // Each response says what it asked D1 (design 182); the dev leg
      // only, since a build made without it folds the counter away.
      VITE_D1_QUERY_TALLY: "1",
      // The door the specs' seeds and reads use (`server-storage.ts`),
      // on by default today.
      X_LOCAL_EXPLORER: "true",
    },
    url: each.origin,
    // Never reuse: with per-worktree ports there is nothing legitimate to
    // reuse, and a busy port must fail loudly rather than hand these tests a
    // server built from a different worktree.
    reuseExistingServer: false,
    timeout: 60_000,
  };
}

/**
 * Garmin's Personal API, stubbed (plan 160, step 9), on a port that
 * follows the app server's, whose `GARMIN_API_ORIGIN` points here
 * (`e2e/garmin/stub-origin.ts`). Synthetic answers only;
 * `e2e/garmin/stub-server.ts` says what it serves.
 */
function garminStub(each: WorkerServer) {
  return {
    command: "tsx e2e/garmin/stub-server.ts",
    env: { GARMIN_STUB_PORT: String(each.stubPort) },
    url: `http://localhost:${String(each.stubPort)}/health`,
    reuseExistingServer: false,
    timeout: 30_000,
  };
}

export default defineConfig({
  testDir: "e2e",
  // A capture shoots every new state four times, page-height, inside the
  // test that reached it, so a test that visits twenty screens outlives the
  // 30s default by far. Only while capturing; CI's runs keep the default.
  ...(isCapturing && { timeout: 15 * 60_000 }),
  // Each worker has a server, a database and a Garmin stub of its own
  // (#461, design 516): one SQLite file takes one writer at a time, and a
  // test must not read what another worker's test wrote. A spec file still
  // runs in order on one worker. How many: `./e2e/support/worker-server`.
  workers,
  // Most waits are on a server's answer, and a CI runner can stall for
  // longer than the default 5 s (#2189). A wait still ends as soon as it is
  // met, so only a failing test takes longer.
  expect: { timeout: 15_000 },
  use: {
    baseURL: own.origin,
    // No page reaches a real site (#2438): everything but this machine goes
    // to a port nothing listens on, and `support/outside-requests.ts` fails
    // the test that asked.
    proxy: { server: "http://127.0.0.1:9", bypass: "localhost,127.0.0.1" },
    // The browser's zone reaches the server in its cookie (#1110), and a
    // time on a UTC clock is marked " UTC". Pinned, so a transcript reads
    // the same on a laptop as on CI's runners, which are UTC.
    timezoneId: "UTC",
  },
  // Plan 161, step 3: the a11y coverage figure and the route check, once
  // the whole run is over (a no-op unless it measured).
  // Design 182, part 2: D1 queries per request, report-only, second.
  globalTeardown: [
    "./e2e/support/a11y-coverage-teardown.ts",
    "./e2e/support/query-report-teardown.ts",
  ],
  // Plan 161, step 4: each test's screen-reader transcript, checked in.
  // One file per test, with no platform or project suffix: the text is
  // the same on a laptop and in CI, and the default template would make
  // a Linux copy of every macOS one.
  snapshotPathTemplate: "{testDir}/transcripts/{testFilePath}/{arg}{ext}",
  // One demo per feature carries the happy-path journey and is recorded; the
  // edge-case specs around it are not. Recording everything would bury the
  // journey in thirty validation cases and make the video unwatchable.
  projects: [
    {
      name: "e2e",
      testIgnore: [
        "**/*.journey.spec.ts",
        "**/*.setup.ts",
        "scratch/**",
        WALKTHROUGHS,
        AUDIT_SPECS,
        WEBKIT_SPECS,
      ],
      // **Depends on `demo-setup` so a signed-in spec can live here.**
      //
      // `verdict-row.spec.ts` needs an owner's session — the verdict screen
      // is owner-only — and reached for `storageStateFor("verdict")`, which
      // only `demo-setup` writes. Locally that passed, because a previous
      // `npm run demo` had left the file in `node_modules/.cache`. CI has no
      // such leftover and the spec failed there with ENOENT: the exact shape
      // CLAUDE.md warns about, where local green is not proof.
      //
      // The alternative was signing up inline in the spec, which is the
      // eleven seconds of form-filling this project exists to avoid — and it
      // would be copied by the next spec that needs an account. The cost is
      // five signups (~5s) before an e2e run that previously needed none.
      dependencies: ["demo-setup"],
    },
    // Creates one account per demo and saves its session, so no demo spends
    // the first eleven seconds of its video filling in a signup form. It is
    // a separate project on purpose: `video` is configured on `demo` alone,
    // so nothing here is recorded.
    { name: "demo-setup", testMatch: "**/*.setup.ts" },
    {
      name: "demo",
      // Plus a PR's throwaway demo (`e2e/scratch/`, gitignored), but only
      // while recording: a scratch spec is never an assertion anyone else
      // runs, so a bare run, CI's included, never sees one (design 180).
      testMatch: demoSlowMo
        ? ["**/*.journey.spec.ts", "scratch/**/*.spec.ts"]
        : "**/*.journey.spec.ts",
      dependencies: ["demo-setup"],
      use: {
        viewport: { width: 1280, height: 720 },
        // "no-preference", explicitly: motion.css collapses moves under
        // reduced motion, and a demo must record the full experience.
        reducedMotion: "no-preference",
        // Pacing and recording are OPT-IN, via DEMO_SLOWMO.
        //
        // A demo that runs at machine speed is unwatchable — the first
        // recording of the auth journey was 1.7s end to end — so `npm run
        // demo` sets DEMO_SLOWMO and every action is paced.
        //
        // But CI does not watch videos, and it was paying the pacing
        // anyway: the closet journey measured 7.7s unpaced against 51.9s
        // paced — 44s of pure waiting, per demo, per run. Worse, it made
        // the 30s default timeout a moving target, which is exactly how
        // that spec broke when a raise landed on a branch written before
        // it. So bare `playwright test` (what CI runs) exercises the demo
        // journeys at full speed and asserts everything they assert.
        // Recording is a separate, deliberate act.
        //
        // **This number is small now, and `scene()` is why** (R-58).
        // Pacing used to be 1800ms on *every* action — keystrokes and
        // trivial clicks included — because one knob had to serve both
        // "keep an action legible" and "give the viewer time to understand
        // a new screen". They want very different amounts of time. So the
        // second job moved to `e2e/support/demo.ts`'s `scene()`, which
        // holds a beat and captions what it is holding for, and this went
        // back to being only the first job. A caption also says what the
        // neighbouring assertion proves, which is what PR review actually
        // checks — see the pr-demo-video skill.
        //
        // Slowing the video in post is not the alternative — Playwright
        // captures ~25fps, so a 7.7s run is ~192 frames, and stretching
        // those over 52s yields under 4fps. A slideshow, not a demo.
        launchOptions: { slowMo: demoSlowMo },
        video: demoSlowMo
          ? { mode: "on", size: { width: 1280, height: 720 } }
          : "off",
      },
    },
    ...walkthroughProjects,
    ...auditProjects,
    ...webkitProjects,
  ],
  webServer: workerServers(workers, runPort).flatMap((each) => [
    appServer(each),
    garminStub(each),
  ]),
});
