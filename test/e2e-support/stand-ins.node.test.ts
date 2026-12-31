/**
 * The services e2e answers on this machine (#2438): each one the fetch
 * registry says can be moved is moved by every e2e server's own vars, no
 * deployed configuration moves any, and the stub's answers are ones the
 * app's own client reads.
 */
import { readdirSync, readFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ownVariables } from "../../e2e/garmin/stub-origin";
import {
  answerRange,
  answerStravaRevoke,
} from "../../e2e/support/outside-stubs";
import { answerSiteverify } from "../../e2e/support/siteverify-stub";
import { workerServer } from "../../e2e/support/worker-server";
import { fetchSinks, type FetchRow } from "../../eslint/fetch-sinks-data";
import { standInOrigin } from "../../src/lib/stand-in-origin";
import {
  breachVerdict,
  RANGE_PATH,
} from "../../src/modules/auth/breached-password";

const REAL = "https://service.example";
const WORKFLOWS = ".github/workflows";

function movers(): string[] {
  return Object.values<FetchRow>(fetchSinks)
    .filter((row) => "movedBy" in row)
    .map((row) => row.movedBy);
}

/**
Every setting that only e2e makes: the ones above, and the one that turns
refusal on (`src/lib/outbound.ts`).
*/
function testSettings(): string[] {
  return [...movers(), "OUTBOUND_STAND_IN"];
}

/**
The deployed configuration, and each file that writes a deployment's vars.
*/
function deployedFiles(): string[] {
  return [
    "wrangler.jsonc",
    ".dev.vars.example",
    ...readdirSync(WORKFLOWS).map((file) => path.join(WORKFLOWS, file)),
  ];
}

/**
Whether a line of `text` that is not a comment names one of the settings.
*/
function doesNameTestSetting(text: string): boolean {
  const setting = new RegExp(
    String.raw`\b(?:${testSettings().join("|")})\b`,
    "u",
  );
  return text
    .split("\n")
    .some((line) => !/^\s*(?:#|\/\/)/u.test(line) && setting.test(line));
}

const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

/**
The origin of a server on this machine that answers with `answer`.
*/
async function serving(
  answer: (request: IncomingMessage, response: ServerResponse) => unknown,
): Promise<string> {
  const server = createServer((request, response) => {
    answer(request, response);
  });
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("expected a port");
  }
  return `http://127.0.0.1:${String(address.port)}`;
}

describe("the settings that move a service", () => {
  it("are each set for an e2e server, to an address the app takes", () => {
    const own = ownVariables(workerServer(1, 3000));
    expect(movers()).toContain("STRAVA_API_ORIGIN");
    for (const name of testSettings()) {
      expect(standInOrigin(own[name], own.BETTER_AUTH_URL, REAL), name).toBe(
        "http://127.0.0.1:8900",
      );
    }
  });

  it("are named by no deployed configuration, but in a comment", () => {
    expect(
      doesNameTestSetting("run: wrangler secret put STRAVA_API_ORIGIN"),
    ).toBe(true);
    expect(doesNameTestSetting("OUTBOUND_STAND_IN=1")).toBe(true);
    expect(doesNameTestSetting("  # STRAVA_API_ORIGIN is not set here")).toBe(
      false,
    );
    expect(
      deployedFiles().filter((file) =>
        doesNameTestSetting(readFileSync(file, "utf8")),
      ),
    ).toEqual([]);
  });
});

describe("the range stand-in", () => {
  it("lists no password as breached, in a body the screen reads", async () => {
    const origin = await serving((request, response) => {
      answerRange((request.url ?? "").slice(RANGE_PATH.length), response);
    });
    expect(await breachVerdict("password", fetch, origin)).toBe("clean");
  });

  it("refuses anything but five characters of a hash", async () => {
    const origin = await serving((_request, response) => {
      answerRange("5BAA61", response);
    });
    expect(await breachVerdict("password", fetch, origin)).toBe("unknown");
  });
});

describe("the Strava stand-in", () => {
  it.each([
    ["200 to the app, with a token", "Basic aWQ6c2VjcmV0", "token=t", 200],
    ["400 with no token", "Basic aWQ6c2VjcmV0", "", 400],
    ["401 to a caller that names no app", "", "token=t", 401],
  ])("answers %s", async (_case, authorization, body, status) => {
    const origin = await serving(answerStravaRevoke);
    const response = await fetch(origin, {
      method: "POST",
      headers: { authorization },
      body,
    });
    expect(response.status).toBe(status);
    expect(await response.text()).toBe("");
  });
});

describe("the siteverify stand-in", () => {
  it("refuses a body past what it holds", async () => {
    const origin = await serving(answerSiteverify);
    const response = await fetch(origin, {
      method: "POST",
      body: `response=${"t".repeat(70_000)}`,
    });
    expect(response.status).toBe(413);
  });
});
