import { afterEach, describe, expect, it, vi } from "vitest";

import { linkReads } from "../../src/db/schema-core";
import { primaryCoreDb } from "../../src/env";
import { httpsUrlSchema, productLinkSchema } from "../../src/lib/contracts";
import { listedWords } from "../../src/lib/contracts/profanity";
import { newUlid } from "../../src/lib/ids";
import { nowSeconds } from "../../src/lib/now";
import { linkTypedGarments } from "../../src/modules/closet/product-link";
import { linesOf } from "../../src/modules/closet/drafts/lines";
import { createItem } from "../../src/modules/closet/service";
import { startingValuesForMany } from "../../src/modules/enrichment/link-reads/reads";
import { jsonLdExtractor } from "../../src/modules/enrichment/rungs/jsonld";
import { addAccount } from "../feed/helpers";

/**
 * A value built on call costs its build at every call (design 373), so a
 * loop with no small limit builds what it needs once, before it. Each
 * builder here still does its own work and is only counted.
 *
 * `httpsUrlSchema` stands for the schemas of an extracted product, which
 * build it once each time they are built.
 */
vi.mock("../../src/lib/contracts/common", { spy: true });
vi.mock("../../src/lib/contracts/profanity", { spy: true });

afterEach(() => {
  vi.clearAllMocks();
});

/**
How many times `work` ran `builder`.
*/
async function buildsFor(
  builder: () => unknown,
  work: () => unknown,
): Promise<number> {
  vi.mocked(builder).mockClear();
  await work();
  return vi.mocked(builder).mock.calls.length;
}

const link = (n: number) => `https://shop.example/p/${String(n)}`;

function pageOf(count: number): string {
  const nodes = Array.from({ length: count }, (_, index) => ({
    "@type": "Product",
    name: `Rover Tee ${String(index)}`,
    url: link(index),
  }));
  return `<script type="application/ld+json">${JSON.stringify(nodes)}</script>`;
}

async function readsOf(count: number): Promise<string[]> {
  const now = nowSeconds();
  const rows = Array.from({ length: count }, () => ({
    id: newUlid(),
    url: `https://shop.example/${newUlid()}`,
    status: "done" as const,
    extracted: JSON.stringify({ brand: "Janji" }),
    claimedAt: now,
    createdAt: now,
  }));
  await primaryCoreDb().insert(linkReads).values(rows);
  return rows.map((row) => row.id);
}

/**
A confirmed runner with `count` garments whose brand is a listed phrase, so none is linked.
*/
async function runnerWith(count: number): Promise<string> {
  const userId = newUlid();
  await addAccount(userId, true);
  for (let made = 0; made < count; made += 1) {
    await createItem(primaryCoreDb(), userId, {
      category: "top",
      name: `Tee ${String(made)}`,
      brand: "Blue Waffle",
    });
  }
  return userId;
}

describe("#2021 · what a loop needs is built once, before it", () => {
  it("builds one link schema for a paste, however many lines", async () => {
    const paste = [1, 2, 3].map((n) => link(n)).join("\n");
    expect(await buildsFor(productLinkSchema, () => linesOf(paste))).toBe(1);
  });

  it("builds a page's stored fields as often for three products as for one", async () => {
    const page = new URL(link(0));
    const builds = (count: number) =>
      buildsFor(httpsUrlSchema, () =>
        jsonLdExtractor.extract(page, pageOf(count)),
      );
    const one = await builds(1);
    expect(one).toBeGreaterThan(0);
    expect(await builds(3)).toBe(one);
  });

  it("builds one extraction schema for a batch of link reads", async () => {
    const ids = await readsOf(3);
    expect(
      await buildsFor(httpsUrlSchema, () =>
        startingValuesForMany(primaryCoreDb(), ids),
      ),
    ).toBe(1);
  });

  it("builds the listed words once for a runner's garments", async () => {
    const userId = await runnerWith(3);
    expect(
      await buildsFor(listedWords, () =>
        linkTypedGarments(primaryCoreDb(), userId),
      ),
    ).toBe(1);
  });
});
