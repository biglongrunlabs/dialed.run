/**
 * `e2e/support/worker-server.ts` works out each Playwright worker's own
 * server (#461, design 516), and `e2e/garmin/stub-origin.ts` what that
 * server's vars say. That a run on them stays green is the suite's to show.
 */
import { describe, expect, it, vi } from "vitest";

import { withOwnVariables } from "../../e2e/garmin/stub-origin";
import {
  serverBeside,
  workerCount,
  workerServer,
  workerServers,
} from "../../e2e/support/worker-server";

/**
 * Every run port a worktree can have: a lane's (3000 to 3299, iOS lanes
 * included) and `e2e:ci`'s (4100 to 4899).
 */
const RUN_PORTS = [
  ...Array.from({ length: 300 }, (_, lane) => 3000 + lane),
  ...Array.from({ length: 800 }, (_, offset) => 4100 + offset),
];
const MOST_WORKERS = 5;

describe("workerServers", () => {
  it("gives the first worker the run's own port and stub, as before", () => {
    expect(workerServer(0, 3000)).toMatchObject({
      port: 3000,
      stubPort: 3900,
      origin: "http://localhost:3000",
    });
  });

  it("gives no two servers of one run a port or a folder in common", () => {
    const servers = workerServers(MOST_WORKERS, 3000);
    const ports = servers.flatMap(({ port, stubPort }) => [port, stubPort]);
    expect(new Set(ports).size).toBe(2 * MOST_WORKERS);
    expect(new Set(servers.map(({ home }) => home)).size).toBe(MOST_WORKERS);
  });

  it("keeps a later worker's server off every other run's first ports", () => {
    const firsts = new Set(
      RUN_PORTS.flatMap((port) => [port, workerServer(0, port).stubPort]),
    );
    const taken = RUN_PORTS.flatMap((port) =>
      workerServers(MOST_WORKERS, port)
        .slice(1)
        .flatMap((server) => [server.port, server.stubPort]),
    ).filter((port) => firsts.has(port));
    expect(taken).toEqual([]);
  });
});

describe("serverBeside", () => {
  it("finds another worker's server from any worker's own", () => {
    const [first, second, third] = workerServers(3, 3007);
    vi.stubEnv("TEST_PARALLEL_INDEX", "1");
    expect(serverBeside(second?.origin ?? "", 0)).toEqual(first);
    expect(serverBeside(second?.origin ?? "", 2)).toEqual(third);
    vi.unstubAllEnvs();
  });
});

describe("workerCount", () => {
  it("is the number asked for, over every default", () => {
    const asked = { E2E_WORKERS: "3", CI: "true", DEMO_SLOWMO: "250" };
    expect(workerCount(asked)).toBe(3);
  });

  it.each(["0", "-1", "1.5", "two"])("refuses %s", (asked) => {
    expect(() => workerCount({ E2E_WORKERS: asked })).toThrow("E2E_WORKERS");
  });

  it("is more than one in CI and on a laptop", () => {
    expect(workerCount({ CI: "true" })).toBeGreaterThan(1);
    expect(workerCount({})).toBeGreaterThan(1);
  });

  it("is one for a recording and for a styling capture", () => {
    expect(workerCount({ DEMO_SLOWMO: "250" })).toBe(1);
    expect(workerCount({ AUDIT_SHOTS: "shots" })).toBe(1);
  });
});

describe("withOwnVariables", () => {
  it("sets its own in place of the file's, and keeps the rest", () => {
    const vars = "A=1\nBETTER_AUTH_URL = 'http://localhost:3000'\nB=x=y\n\n";
    expect(
      withOwnVariables(vars, { BETTER_AUTH_URL: "http://localhost:8000" }),
    ).toBe("A=1\nB=x=y\nBETTER_AUTH_URL=http://localhost:8000\n");
  });
});
