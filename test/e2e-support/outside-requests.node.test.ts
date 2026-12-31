/**
 * How an e2e test that asked for a real site fails (#2438): what the
 * browser says of the request, the list the app's server adds to, and the
 * message.
 */
import { createServer } from "node:http";

import { describe, expect, it, onTestFinished } from "vitest";

import {
  failOnOutside,
  outsideHostOf,
  refusalLines,
} from "../../e2e/support/outside-requests";
import { refusalList, REFUSALS_MAX } from "../../e2e/support/refusals";

const CHROMIUM = "net::ERR_PROXY_CONNECTION_FAILED";
const WEBKIT = "Could not connect to the server.";

describe("a request the browser could not make", () => {
  it.each([CHROMIUM, WEBKIT])("names a real site's host: %s", (error) => {
    expect(outsideHostOf("https://unpkg.com/react?t=1", error)).toBe(
      "unpkg.com",
    );
  });

  it.each([
    ["the page's policy blocked it", "https://a.example/", "csp"],
    ["the spec aborted it", "https://a.example/", "net::ERR_FAILED"],
    ["the page went away", "https://a.example/", "net::ERR_ABORTED"],
    ["nobody has the name", "https://patagonia.invalid/houdini", CHROMIUM],
    ["the browser gave no reason", "https://a.example/", undefined],
    ["it was for the app, which had stopped", "http://localhost:3/", WEBKIT],
    ["it was for the stub, which had stopped", "http://127.0.0.1:3/", WEBKIT],
  ])("does not count when %s", (_case, url, error) => {
    expect(outsideHostOf(url, error)).toBeUndefined();
  });
});

async function stub(): Promise<string> {
  const answer = refusalList();
  const server = createServer((request, response) => {
    void answer(request, response);
  });
  onTestFinished(() => {
    server.close();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("expected a port");
  }
  return `http://127.0.0.1:${String(address.port)}/refused`;
}

async function linesAt(url: string): Promise<string[]> {
  const response = await fetch(url);
  return refusalLines(await response.json());
}

describe("the stub's list of refusals", () => {
  it("leaves out the names no real site has, and only those", () => {
    const sent = [
      "patagonia.invalid",
      "harrier.example:8443",
      "shop.test",
      "example.com",
      "invalid.run",
      "an address with no host",
    ].map((host) => JSON.stringify({ host, caller: "product-page" }));

    expect(refusalLines(sent)).toStrictEqual([
      "the server's product-page asked for example.com",
      "the server's product-page asked for invalid.run",
      "the server's product-page asked for an address with no host",
    ]);
  });

  it("hands back what the server was refused, once", async () => {
    const url = await stub();
    const told = await fetch(url, {
      method: "POST",
      body: JSON.stringify({ host: "www.strava.com", caller: "strava" }),
    });
    expect(told.status).toBe(204);

    expect(await linesAt(url)).toStrictEqual([
      "the server's strava asked for www.strava.com",
    ]);
    expect(await linesAt(url)).toStrictEqual([]);
  });

  it("keeps no more than it needs to name what is wrong", async () => {
    const url = await stub();
    const body = JSON.stringify({ host: "a.example.com", caller: "weather" });
    for (let sent = 0; sent <= REFUSALS_MAX; sent += 1) {
      await fetch(url, { method: "POST", body });
    }
    expect(await linesAt(url)).toHaveLength(REFUSALS_MAX);
  });

  it("refuses a body past what it holds", async () => {
    const url = await stub();
    const response = await fetch(url, {
      method: "POST",
      body: "x".repeat(70_000),
    });
    expect(response.status).toBe(413);
    expect(await linesAt(url)).toStrictEqual([]);
  });
});

describe("the failure", () => {
  it("names each request once", () => {
    const line = "the browser asked for unpkg.com";
    expect(() => {
      failOnOutside([
        line,
        line,
        "the server's strava asked for x.example.com",
      ]);
    }).toThrow(
      `In this one:\n  ${line}\n  the server's strava asked for x.example.com\nAnswer`,
    );
  });

  it("is none when nothing was asked for", () => {
    expect(() => {
      failOnOutside([]);
    }).not.toThrow();
  });
});
