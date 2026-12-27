import { describe, expect, it } from "vitest";

import {
  audienceGender,
  jsonLdExtractor,
} from "../../src/modules/enrichment/rungs/jsonld";

const PAGE = new URL("https://shop.example.com/p");

function pageWith(...blocks: readonly string[]): string {
  const scripts = blocks
    .map((block) => `<script type="application/ld+json">${block}</script>`)
    .join("");
  return `<html><head>${scripts}</head><body>a page</body></html>`;
}

describe("the JSON-LD rung", () => {
  it("reads a plain Product node", () => {
    const html = pageWith(
      JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Product",
        name: "Rover Half-Zip",
        brand: "Janji",
        image: "https://cdn.example.com/rover.jpg",
        material: "88% polyester, 12% elastane",
        category: "Tops",
      }),
    );

    // `material` is in the payload and deliberately **not** in the answer:
    // the rung stopped reading it on 2026-09-14. It answered on 2 of 22
    // real pages where the model answered on 22, and agreed with it on both
    // — so composition has one source, and this rung is for the cheap
    // declared facts it is carrying instead (name on 19 of 22, image on 21).
    expect(jsonLdExtractor.extract(PAGE, html)).toStrictEqual({
      name: "Rover Half-Zip",
      brand: "Janji",
      categoryHint: "Tops",
      imageUrl: "https://cdn.example.com/rover.jpg",
    });
  });

  it.each([
    ["a brand object", { brand: { name: "Janji" } }],
    ["a brand list", { brand: ["Janji", "Other"] }],
    ["a brand string", { brand: "Janji" }],
  ])("accepts %s, because schema.org permits all three", (_label, fields) => {
    const html = pageWith(JSON.stringify({ "@type": "Product", ...fields }));
    expect(jsonLdExtractor.extract(PAGE, html)?.brand).toBe("Janji");
  });

  it("takes the first image when a page lists several", () => {
    const html = pageWith(
      JSON.stringify({
        "@type": "Product",
        image: [{ url: "https://cdn.example.com/a.jpg" }, "https://b.jpg"],
      }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)?.imageUrl).toBe(
      "https://cdn.example.com/a.jpg",
    );
  });

  it("takes a list's first brand however the rest of the list reads", () => {
    const html = pageWith(
      JSON.stringify({
        "@type": "Product",
        name: "AFO Middle Short",
        brand: [
          { name: "Janji" },
          42,
          ...Array.from({ length: 1000 }, () => 0),
        ],
      }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)).toMatchObject({
      brand: "Janji",
    });
  });

  it("takes no brand from a list whose first entry is not one, or an empty list", () => {
    for (const brand of [[42, { name: "Janji" }], []]) {
      const html = pageWith(
        JSON.stringify({ "@type": "Product", name: "Tee", brand }),
      );
      expect(jsonLdExtractor.extract(PAGE, html)).toStrictEqual({
        name: "Tee",
      });
    }
  });

  it("finds the Product inside an @graph of other things", () => {
    // The common real shape: Organization, BreadcrumbList and WebPage share
    // the block, and the Product is somewhere among them.
    const html = pageWith(
      JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "Organization", name: "Example Shop" },
          { "@type": "BreadcrumbList", itemListElement: [] },
          { "@type": "Product", name: "Rover Half-Zip" },
        ],
      }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe("Rover Half-Zip");
  });

  it("matches a namespaced type", () => {
    // Some shops emit "schema:Product" or a full URL — it ends with Product
    // rather than starting with it.
    const html = pageWith(
      JSON.stringify({ "@type": "schema:Product", name: "Rover Half-Zip" }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe("Rover Half-Zip");
  });

  it("matches when @type is a list, on any entry", () => {
    // Deliberately a list where only ONE entry is a Product, and it is not
    // the first — "every" instead of "some" would reject it, and a list of
    // Product-ish names would hide the difference.
    const html = pageWith(
      JSON.stringify({
        "@type": ["ItemPage", "schema:Product"],
        name: "Rover Half-Zip",
      }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe("Rover Half-Zip");
  });

  it("ignores a non-string entry in an @type list", () => {
    const html = pageWith(
      JSON.stringify({ "@type": [42, "Product"], name: "Rover Half-Zip" }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe("Rover Half-Zip");
  });

  it("is not derailed by a null in the graph", () => {
    // `typeof null === "object"`, so a walk that skips the null check reads
    // a property off it and throws — losing the rung to a page that merely
    // had a hole in its list.
    // The hole is written out as a literal null, which is the point — the
    // document really does contain one.
    const html = pageWith(
      '{"@graph":[null,{"@type":"Product","name":"Rover Half-Zip"}]}',
    );
    expect(html).toContain("null");
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe("Rover Half-Zip");
  });

  it("steps over a broken block to reach a good one", () => {
    // Pages routinely ship one malformed script beside a working one, and a
    // throw here would lose the rung entirely.
    const html = pageWith(
      "{ not json at all ",
      JSON.stringify({ "@type": "Product", name: "Rover Half-Zip" }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe("Rover Half-Zip");
  });

  it("drops a bad field without losing the good ones", () => {
    // The reason each field is parsed alone: a shop publishing `name: 42`
    // must not cost us the brand and the image as well.
    const html = pageWith(
      JSON.stringify({
        "@type": "Product",
        name: 42,
        brand: "Janji",
        image: "https://cdn.example.com/rover.jpg",
      }),
    );
    const extracted = jsonLdExtractor.extract(PAGE, html);
    expect(extracted?.name).toBeUndefined();
    expect(extracted?.brand).toBe("Janji");
    expect(extracted?.imageUrl).toBe("https://cdn.example.com/rover.jpg");
  });

  it("says nothing rather than something empty", () => {
    const bare = pageWith(JSON.stringify({ "@type": "Product" }));
    const notAProduct = pageWith(
      JSON.stringify({ "@type": "Organization", name: "Shop" }),
    );
    expect(jsonLdExtractor.extract(PAGE, "<html></html>")).toBeUndefined();
    // A Product with no readable field is nothing, not an empty object: the
    // ladder would otherwise treat it as a rung that succeeded.
    expect(jsonLdExtractor.extract(PAGE, bare)).toBeUndefined();
    expect(jsonLdExtractor.extract(PAGE, notAProduct)).toBeUndefined();
  });

  it("does not follow a document into an infinite nest", () => {
    // A hostile page can nest as deep as it likes; the walk is bounded and
    // simply does not find the Product buried past the limit.
    let nested: Record<string, unknown> = {
      "@type": "Product",
      name: "Too deep",
    };
    for (let depth = 0; depth < 12; depth += 1) nested = { inner: nested };
    const buried = pageWith(JSON.stringify(nested));
    expect(jsonLdExtractor.extract(PAGE, buried)).toBeUndefined();
  });

  it("reads a ProductGroup's variant codes and offers' stock (design 364 §4)", () => {
    const html = pageWith(
      JSON.stringify({
        "@type": "ProductGroup",
        name: "Rover",
        productGroupID: "rv",
        hasVariant: [
          {
            "@type": "Product",
            gtin13: "4006381333931",
            offers: { availability: "https://schema.org/InStock" },
          },
        ],
      }),
    );
    const found = jsonLdExtractor.extract(PAGE, html);
    expect(found?.codes).toEqual([
      { kind: "group", code: "RV" },
      { kind: "gtin", code: "04006381333931" },
    ]);
    expect(found?.availability).toBe("in_stock");
  });

  it("carries no codes or stock for a product that has neither", () => {
    const found = jsonLdExtractor.extract(
      PAGE,
      pageWith(JSON.stringify({ "@type": "Product", name: "Rover" })),
    );
    expect(found).not.toHaveProperty("codes");
    expect(found).not.toHaveProperty("availability");
  });

  it("is the jsonld rung", () => {
    expect(jsonLdExtractor.rung).toBe("jsonld");
  });

  it("rejects an @type list with no Product in it", () => {
    // The other side of "some": a list of types we do not want must not
    // match, and a predicate that ignores its argument would match them all.
    const html = pageWith(
      JSON.stringify({
        "@type": ["ItemPage", "WebPage"],
        name: "Not a product",
      }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)).toBeUndefined();
  });

  it.each([
    [6, "Rover Half-Zip"],
    [7, undefined],
  ])("walks %i levels deep and no further", (levels, expected) => {
    // The bound exists so a hostile document cannot cost us the isolate, and
    // an off-by-one either loses real pages or walks one level too far.
    let nested: Record<string, unknown> = {
      "@type": "Product",
      name: "Rover Half-Zip",
    };
    for (let depth = 0; depth < levels; depth += 1) nested = { inner: nested };
    const html = pageWith(JSON.stringify(nested));
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe(expected);
  });

  it("keeps looking when the first Product block says nothing", () => {
    // A page can carry a stub Product node before the real one. Returning on
    // the first node found — rather than the first that yields a field —
    // would stop at the stub and report nothing.
    const html = pageWith(
      JSON.stringify({ "@type": "Product" }),
      JSON.stringify({ "@type": "Product", name: "Rover Half-Zip" }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe("Rover Half-Zip");
  });

  it.each([
    ['<script id="seo" type="application/ld+json">', "before the type"],
    ['<script type="application/ld+json" data-schema="product">', "after it"],
    ["<script type='application/ld+json'>", "single-quoted"],
  ])("reads a block with attributes %s", (openTag) => {
    // Real shops put ids, data attributes and single quotes on these tags. A
    // pattern that only allows exactly one character either side of `type`
    // matches the tidy fixture and nothing in the wild.
    const html = `<html><head>${openTag}${JSON.stringify({
      "@type": "Product",
      name: "Rover Half-Zip",
    })}</script></head></html>`;
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe("Rover Half-Zip");
  });

  it("reads only ld+json blocks, however product-shaped another script is", () => {
    // A theme's own JSON can carry `@type: Product` too; it is not a
    // declaration and the rung must not read it as one.
    const html = `<html><script type="application/json">${JSON.stringify({
      "@type": "Product",
      name: "Not declared",
    })}</script></html>`;
    expect(jsonLdExtractor.extract(PAGE, html)).toBeUndefined();
  });

  it("steps over a script with no type attribute at all", () => {
    // Most scripts on a page have none. Reading the type off one must not
    // throw, and the block behind it must still be found.
    const html = `<html><script>var x = 1;</script>${pageWith(
      JSON.stringify({ "@type": "Product", name: "Rover Half-Zip" }),
    )}</html>`;
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe("Rover Half-Zip");
  });

  it("reads a block whose JSON contains markup", () => {
    // The bug a capture group hid: `>([^<]*)</script>` stops at the first
    // `<` inside the payload, so a description carrying HTML truncated the
    // JSON mid-string and the whole block failed to parse — silently, and
    // on exactly the pages most likely to describe a fabric.
    const html = pageWith(
      JSON.stringify({
        "@type": "Product",
        name: "Rover Half-Zip",
        description: "<p>Built for cold mornings.</p>",
        material: "88% polyester",
      }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe("Rover Half-Zip");
  });

  it.each([
    ["ProductGroup", "the type every garment with sizes uses"],
    ["schema:ProductGroup", "namespaced"],
    ["https://schema.org/ProductGroup", "written as a full URL"],
    ["ProductModel", "a specific model of one"],
  ])("matches @type %s — %s", (type) => {
    // The bug this replaced: `endsWith("Product")` rejects "ProductGroup",
    // which is what Nike, Arc'teryx and Smartwool all publish. The rung fell
    // through to Open Graph on the pages with the richest declared data, and
    // nothing said so.
    const html = pageWith(
      JSON.stringify({ "@type": type, name: "Rover Half-Zip" }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)?.name).toBe("Rover Half-Zip");
  });

  it("still rejects a type that merely ends in Product", () => {
    // The old check was a suffix test, so it accepted anything ending that
    // way. The new one compares the local name, so a different type with a
    // Product-ish tail is not a product.
    const html = pageWith(
      JSON.stringify({ "@type": "SomeOtherProduct", name: "Not ours" }),
    );
    expect(jsonLdExtractor.extract(PAGE, html)).toBeUndefined();
  });
});

function product(name: string | undefined, fields: object = {}): object {
  return { "@type": "Product", name, ...fields };
}

/**
 * The shape of the Zappos page behind #1758, from design 364's eval: the
 * page is the single pair (product 8570590), and its recommended products
 * are marked up ahead of it, the 3-pack first. Written out here rather than
 * stored, because the page is the shop's.
 */
describe("the page's own product, among the ones it recommends (#1758)", () => {
  const OWN_URL = new URL(
    "https://www.zappos.com/p/feetures-elite-light-cushion-no-show-tab/product/8570590",
  );
  const OWN = "Elite Light Cushion No Show Tab";
  const PACK = `${OWN} 3-Pair Pack`;

  function nameOf(
    products: readonly object[],
    { head = "", url = OWN_URL }: { head?: string; url?: URL } = {},
  ): string | undefined {
    const html = pageWith(...products.map((one) => JSON.stringify(one)));
    return jsonLdExtractor.extract(url, `${head}${html}`)?.name;
  }

  it("reads the page's own product when fifteen others come first", () => {
    const recommended = Array.from({ length: 15 }, (_, index) =>
      product(index === 0 ? PACK : `Recommended Sock ${String(index)}`, {
        url: `https://www.zappos.com/p/other/product/${String(8_187_716 + index)}`,
      }),
    );
    const own = product(OWN, { sku: "8570590", aggregateRating: {} });
    const head = `<meta property="og:title" content="Unisex Feetures ${OWN}"><title>Unisex Feetures ${OWN}</title>`;
    expect(nameOf([...recommended, own], { head })).toBe(OWN);
  });

  it.each([
    ["its url", { url: OWN_URL.href }],
    ["its @id", { "@id": OWN_URL.href }],
    ["a url with a variant's query", { url: `${OWN_URL.href}?color=9` }],
    ["a url with a slash at its end", { url: `${OWN_URL.href}/` }],
    ["a url with no host", { url: OWN_URL.pathname }],
    ["an @id that is a hash on the page", { "@id": "#product" }],
  ])("knows the page's own by %s", (_label, fields) => {
    const other = { url: "https://www.zappos.com/p/other/product/1" };
    expect(nameOf([product(PACK, other), product(OWN, fields)])).toBe(OWN);
  });

  it("reads a page address with a slash at its end as the same page", () => {
    const products = [product(PACK), product(OWN, { url: OWN_URL.href })];
    expect(nameOf(products, { url: new URL(`${OWN_URL.href}/`) })).toBe(OWN);
  });

  it.each([
    ["the same path on another host", `https://other.com${OWN_URL.pathname}`],
    ["another path on this host", "https://www.zappos.com/p/other/product/1"],
    ["no address at all", "https://"],
  ])("does not take %s for the page", (_label, url) => {
    expect(nameOf([product(PACK), product(OWN, { url })])).toBe(PACK);
  });

  it.each([
    ["og:title", `<meta property="og:title" content="Feetures ${OWN}">`],
    ["<title>", `<title>${OWN} | Zappos</title>`],
  ])("knows the page's own by the %s that names it", (_label, head) => {
    expect(nameOf([product(PACK), product(OWN)], { head })).toBe(OWN);
  });

  it("does not take a product with no name, or no word in it, as named", () => {
    const head = `<title>${OWN}</title>`;
    const unnamed = product(undefined, { brand: "Feetures" });
    expect(nameOf([unnamed, product(OWN)], { head })).toBe(OWN);
    expect(nameOf([product("—"), product(OWN)], { head })).toBe(OWN);
  });

  it.each([
    ["aggregateRating", { aggregateRating: { ratingValue: 4.5 } }],
    ["review", { review: [] }],
  ])("knows the page's own by its %s, when nothing else says", (_l, fields) => {
    expect(nameOf([product(PACK), product(OWN, fields)])).toBe(OWN);
  });

  it("puts the address over the title, and the title over reviews", () => {
    const head = `<title>${PACK}</title>`;
    const reviewed = { aggregateRating: {} };
    expect(
      nameOf([product(PACK, reviewed), product(OWN, { url: OWN_URL.href })], {
        head,
      }),
    ).toBe(OWN);
    expect(nameOf([product("Socks", reviewed), product(PACK)], { head })).toBe(
      PACK,
    );
  });

  it("settles a tie on one sign by the next", () => {
    const here = { "@id": "#product" };
    const head = `<title>${OWN}</title>`;
    expect(nameOf([product(PACK, here), product(OWN, here)], { head })).toBe(
      OWN,
    );
  });

  it("takes the first when nothing tells them apart", () => {
    expect(nameOf([product(PACK), product(OWN)])).toBe(PACK);
  });

  it("finds it among products in one block's list", () => {
    const graph = {
      "@graph": [product(PACK), product(OWN, { url: OWN_URL.href })],
    };
    expect(nameOf([graph])).toBe(OWN);
  });

  it("reads a product inside another as part of it, not as the page's", () => {
    const related = product(PACK, { url: OWN_URL.href });
    expect(nameOf([product(OWN, { isRelatedTo: related })])).toBe(OWN);
  });
});

/**
The rung's read of a Product with this audience.
*/
function named(audience: unknown) {
  return jsonLdExtractor.extract(
    PAGE,
    pageWith(JSON.stringify({ "@type": "Product", name: "Rover", audience })),
  );
}

describe("audienceGender: the gender a product's audience names (design 369 §2)", () => {
  it.each([
    ["male", "men"],
    ["Female", "women"],
    ["unisex", "unisex"],
    ["https://schema.org/Female", "women"],
    ["schema:Male", "men"],
  ])("reads a suggestedGender of %s as %s", (suggestedGender, gender) => {
    expect(audienceGender({ suggestedGender })).toBe(gender);
  });

  it("reads a kids' audienceType as kids, over its suggestedGender", () => {
    expect(
      audienceGender({ audienceType: "Boys'", suggestedGender: "male" }),
    ).toBe("kids");
    expect(audienceGender({ audienceType: "Youth" })).toBe("kids");
  });

  it("reads an audienceType that names an adult's gender as nothing of its own", () => {
    expect(audienceGender({ audienceType: "Men" })).toBeUndefined();
    expect(
      audienceGender({ audienceType: "Women", suggestedGender: "male" }),
    ).toBe("men");
  });

  it("reads a suggestedMinAge under 13 as kids", () => {
    expect(audienceGender({ suggestedMinAge: 4 })).toBe("kids");
    expect(
      audienceGender({ suggestedMinAge: 12, suggestedGender: "female" }),
    ).toBe("kids");
  });

  it("reads a suggestedMinAge of 13 or more as no kids' cut", () => {
    expect(audienceGender({ suggestedMinAge: 13 })).toBeUndefined();
    expect(
      audienceGender({ suggestedMinAge: 18, suggestedGender: "male" }),
    ).toBe("men");
    expect(audienceGender({ suggestedMinAge: "4" })).toBeUndefined();
  });

  it("reads none from no audience, or one of no shape", () => {
    expect(audienceGender(undefined)).toBeUndefined();
    // JSON's null, as a page publishes it.
    expect(audienceGender(JSON.parse("null"))).toBeUndefined();
    expect(audienceGender("Men")).toBeUndefined();
    expect(audienceGender({ suggestedGender: "other" })).toBeUndefined();
  });

  it("is what the rung reads off a Product's audience, or its list's first", () => {
    expect(named({ suggestedGender: "female" })?.gender).toBe("women");
    expect(
      named([{ suggestedGender: "male" }, { suggestedGender: "female" }])
        ?.gender,
    ).toBe("men");
    expect(named(undefined)).not.toHaveProperty("gender");
  });
});
