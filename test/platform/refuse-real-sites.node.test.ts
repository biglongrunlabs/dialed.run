import { createServer } from "node:http";

import { describe, expect, it, onTestFinished } from "vitest";

import { failIfReached, NETWORK_REFUSED } from "./refuse-network";

/**
 * The `node` project's network (`test/node-setup.ts`): this machine
 * answers, and a real site is refused and fails the test that asked.
 */
describe("the node project's network", () => {
  it("lets a server on this machine answer", async () => {
    const server = createServer((_request, response) => {
      response.end("here");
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

    const response = await fetch(`http://127.0.0.1:${String(address.port)}/`);

    expect(await response.text()).toBe("here");
    expect(() => {
      failIfReached();
    }).not.toThrow();
  });

  it("refuses a real site, and fails the test that asked", async () => {
    await expect(fetch("https://api.openai.com/v1/models")).rejects.toThrow(
      `${NETWORK_REFUSED}: https://api.openai.com`,
    );
    expect(() => {
      failIfReached();
    }).toThrow(`${NETWORK_REFUSED}; this test asked https://api.openai.com`);
  });
});
