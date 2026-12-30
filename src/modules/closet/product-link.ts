/**
 * Naming a garment, and the link a confirmation owes (design 133, D-113 Q1).
 *
 * An unconfirmed runner's garments save as typed with no `product_id`,
 * because products and brands are shared rows and an unconfirmed address
 * must not add to them. Confirming owes the link as an outbox row in the
 * same batch (law 8c), and the hourly drain runs it.
 *
 * **One link, whenever it happens**: `nameItem` and `linkTypedGarments` both
 * write `linkedColumns`, so an answer gives the same row whether the runner
 * confirmed before it or after.
 *
 * **Re-runnable from any point** (law 1): it reads only rows still unlinked,
 * and the find-or-create is idempotent on the normalized brand and name, so
 * two runs at once write the same ids.
 */
import { and, eq, isNull, sql } from "drizzle-orm";

import type { PrimaryCoreDb } from "../../env";
import type { SQLiteUpdateSetSource } from "drizzle-orm/sqlite-core";

import { wardrobeItems } from "../../db/schema-core";
import type { ShownName } from "../../lib/contracts";
import { isListedName, listedWords } from "../../lib/contracts/profanity";
import { ownedBy } from "../../lib/sql/owned";
import { normalizeIdentity } from "../../lib/normalize";
import { changedSinceLoaded } from "../../lib/seen-revision";
import { isUnconfirmed } from "../account/verification";
import { captureException } from "../ops/sentry";
import {
  OWED_AGAIN,
  outboxInsert,
  oweOutbox,
  type OutboxHandler,
} from "../ops/outbox";
import { createOrGetBrand } from "../products";
import { isListedProductName } from "../products/matching";
import {
  claimSharedRows,
  getOwnedItem,
  isCatalogueName,
  productLinkFor,
  updateOwnedItem,
  type OverSharedRows,
  type WardrobeItemRow,
} from "./service";
import { isTapListPlaceholder } from "./tap-list-placeholder";

type Report = typeof captureException;

/**
 * The typed brand, trimmed in SQL so the filter and the value are one
 * expression: a row whose brand is missing or blank is never read. Built
 * on use, not at module scope (CLAUDE.md, the client bundle).
 */
function typedBrand() {
  return sql<string>`trim(${wardrobeItems.brand})`;
}

type TypedRow = Readonly<{
  id: string;
  category: WardrobeItemRow["category"];
  brand: string;
  name: string;
  productUrl: string | null;
  type: string | null;
  /**
The runner's choice (design 369 §4), the gender of the product it links.
*/
  gender: WardrobeItemRow["gender"];
}>;

/**
 * The columns a link writes. A brand-only answer joins the shared brands,
 * in their spelling, and links no product (rule 04: resolving a product
 * from a brand and no model would invent one named after nothing);
 * anything else links its product as a save would. Both are counted
 * (`claimSharedRows`): past the runner's day's count no shared row is
 * made, the columns are none, and `until` is when the count starts again.
 */
async function linkedColumns(
  db: PrimaryCoreDb,
  userId: string,
  row: TypedRow,
  isBrandOnly: boolean,
): Promise<LinkedColumns> {
  if (isBrandOnly) {
    const claim = await claimSharedRows(db, userId, row.brand);
    if (!claim.isAllowed) return { columns: {}, until: claim.until };
    const found = await createOrGetBrand(db, row.brand);
    return { columns: { brand: found.name } };
  }
  // One match decision a garment, however often it is linked.
  const link = await productLinkFor(db, row, userId, { garmentId: row.id });
  // The runner's type wins (D-75, R-112): a type picked on F is what they
  // said the piece is, and the product only fills a blank — as a save
  // does (`withResolvedProduct`).
  return "until" in link
    ? { columns: {}, until: link.until }
    : { columns: { productId: link.productId, type: row.type ?? link.type } };
}

/**
What a link writes, and when the runner's count starts again if it wrote
nothing for being past it.
*/
interface LinkedColumns {
  readonly columns: SQLiteUpdateSetSource<typeof wardrobeItems>;
  readonly until?: number;
}

/**
 * P2.5's write: give a generic garment an identity, and change nothing else
 * about it.
 *
 * **It links a record, it never replaces one** (design §AC rule 05): the row
 * keeps its id, so its verdicts and wear counts stay attached. Not through
 * `updateItem`, which rebuilds the whole row from a `Garment`, and P2.5 has
 * no attribute fields to rebuild it from.
 *
 * **Brand alone is a legitimate answer** (rule 04): it gets no `product_id`,
 * and keeps the tap list's name, which is how the later link tells it from a
 * named model.
 *
 * **An unconfirmed runner names their own row and nothing shared** (D-113
 * Q1): written as typed, and confirming owes the link (`linkTypedGarments`).
 *
 * **Held to the name shown** (design 325), when the press says it: a repeat
 * that already landed answers the piece as it stands, and a piece renamed
 * since is refused, so a late copy never names it back.
 */
export async function nameItem(
  db: PrimaryCoreDb,
  userId: string,
  itemId: string,
  identity: { brand: string; model?: string | undefined },
  shown?: ShownName,
): Promise<WardrobeItemRow> {
  const model = identity.model?.trim() ?? "";
  const row = await getOwnedItem(db, userId, itemId);
  if (shown !== undefined && !isAsShown(row, shown)) {
    return answeredOrRefused(row, { brand: identity.brand, model }, shown);
  }
  const held =
    shown === undefined ? undefined : { shown, brand: identity.brand, model };
  // A new name owes nothing to an old one's product: the link below
  // writes the product this name links, and a name saved as typed has
  // none, as an edit's save drops it (`withResolvedProduct`).
  const typed = {
    brand: identity.brand.trim(),
    name: model === "" ? row.name : model,
    origin: "manual" as const,
  };
  // An update skips an `undefined` column, so the clear is spelled in SQL.
  const asTyped = { ...typed, productId: sql`NULL` };
  // Unconfirmed, a listed word (design 232) as typed or as the product
  // would be made under it, or a name the catalogue cannot take (#1211, as
  // `isLinkable`): saved as typed, no shared row.
  const listed = listedWords();
  if (
    !isCatalogueName(typed.brand, typed.name) ||
    isListedName(typed.brand, listed) ||
    isListedProductName(typed.brand, typed.name, listed) ||
    (await isUnconfirmed(db, userId))
  ) {
    return writtenName(db, { userId, itemId, values: asTyped, held });
  }
  const link = await linkedColumns(
    db,
    userId,
    { ...row, ...typed },
    model === "",
  );
  // Past the runner's day's count of new shared rows the columns are
  // none, so the row is saved as typed.
  return writtenName(db, {
    userId,
    itemId,
    values: { ...asTyped, ...link.columns },
    held,
  });
}

function isAsShown(
  row: Pick<WardrobeItemRow, "brand" | "name">,
  shown: ShownName,
): boolean {
  return row.brand === shown.brand && row.name === shown.name;
}

/**
 * A naming whose piece no longer reads as the page showed it: the piece,
 * when it already holds this press's name (a repeat that landed, its brand
 * perhaps the catalogue's spelling), or refused.
 */
function answeredOrRefused(
  row: WardrobeItemRow,
  { brand, model }: Readonly<{ brand: string; model: string }>,
  shown: ShownName,
): WardrobeItemRow {
  const name = model === "" ? shown.name : model;
  // A press's naming always leaves a brand, so a piece with none does not
  // hold it.
  const isThisName =
    row.brand !== null &&
    normalizeIdentity(row.brand) === normalizeIdentity(brand) &&
    normalizeIdentity(row.name) === normalizeIdentity(name);
  if (isThisName) return row;
  throw changedSinceLoaded();
}

/**
 * The naming's write: held to the name shown when there is one, so a
 * rename that lands after the read above makes it miss. The piece is read
 * again either way and answered as `answeredOrRefused` says: it holds
 * this press's name when this write or a copy of it landed, and is
 * refused when a rename beat it.
 */
async function writtenName(
  db: PrimaryCoreDb,
  write: Readonly<{
    userId: string;
    itemId: string;
    values: SQLiteUpdateSetSource<typeof wardrobeItems>;
    held: { shown: ShownName; brand: string; model: string } | undefined;
  }>,
): Promise<WardrobeItemRow> {
  const { userId, itemId, values, held } = write;
  if (held === undefined) return updateOwnedItem(db, userId, itemId, values);
  const { shown } = held;
  await db
    .update(wardrobeItems)
    .set(values)
    .where(
      and(
        ownedBy(wardrobeItems, { id: itemId, userId }),
        sql`${wardrobeItems.brand} IS ${shown.brand}`,
        eq(wardrobeItems.name, shown.name),
      ),
    );
  return answeredOrRefused(await getOwnedItem(db, userId, itemId), held, shown);
}

/**
 * Whether the shared catalogue can take this row: a brand and a name that
 * both normalize to something ("?" does not). Anything else would make
 * `createOrGetBrand` or `resolveProduct` throw on every run, so it stays as
 * typed and is not retried.
 */
function isLinkable(row: TypedRow, listed: ReadonlySet<string>): boolean {
  return (
    isCatalogueName(row.brand, row.name) &&
    // A listed word makes no shared row (design 232), as typed or as the
    // product would be made under it.
    !isListedName(row.brand, listed) &&
    !isListedProductName(row.brand, row.name, listed)
  );
}

/**
Garments one `product_link` run links (design 232).
*/
export const LINK_BATCH = 25;

/**
 * Link every garment of this runner's that carries a typed brand and no
 * product; nothing for a runner still unconfirmed.
 *
 * **Each row is its own**: a failed row is reported with its id (law 7) while
 * the rest still link, then the run throws, so the outbox row stays owed and
 * the retry reads only what is still unlinked.
 *
 * **Counted** (`claimSharedRows`): past the runner's day's count of new
 * shared rows the run stops and answers when the count starts again.
 *
 * **Bounded**: at most `LINK_BATCH` garments a run, since each costs several
 * D1 calls from one cron invocation's budget. Past it the answer is `more`.
 */
export async function linkTypedGarments(
  db: PrimaryCoreDb,
  userId: string,
  report: Report = captureException,
): Promise<LinkRun> {
  if (await isUnconfirmed(db, userId)) return "linked";
  // `wardrobe_user_category` leads on the runner, so this reads only
  // their rows.
  const rows = await db
    .select({
      id: wardrobeItems.id,
      category: wardrobeItems.category,
      brand: typedBrand(),
      name: wardrobeItems.name,
      productUrl: wardrobeItems.productUrl,
      type: wardrobeItems.type,
      gender: wardrobeItems.gender,
    })
    .from(wardrobeItems)
    .where(
      and(
        eq(wardrobeItems.userId, userId),
        isNull(wardrobeItems.productId),
        sql`${typedBrand()} <> ''`,
      ),
    );
  const listed = listedWords();
  const linkable = rows.filter((row) => isLinkable(row, listed));
  let failed = 0;
  for (const row of linkable.slice(0, LINK_BATCH)) {
    try {
      const link = await linkedColumns(
        db,
        userId,
        row,
        isTapListPlaceholder(row),
      );
      // Past the runner's day's count: the rest wait for it to start again.
      if (link.until !== undefined) return { until: link.until };
      await db
        .update(wardrobeItems)
        .set(link.columns)
        .where(ownedBy(wardrobeItems, { id: row.id, userId }));
    } catch (error) {
      failed += 1;
      report(error, { surface: "product-link", userId, itemId: row.id });
    }
  }
  if (failed > 0) {
    throw new Error(`${String(failed)} garment(s) did not link`);
  }
  return linkable.length > LINK_BATCH ? "more" : "linked";
}

/**
 * What a link run answers: everything owed is linked, more are owed to the
 * next drain, or the runner's count of new shared rows is spent until
 * `until`.
 */
export type LinkRun = "linked" | "more" | OverSharedRows;

/**
 * What links a newly confirmed runner's typed garments: `linkTypedGarments`
 * in production, and a test's own where it hands the firing one.
 */
type ProductLinker = (db: PrimaryCoreDb, userId: string) => Promise<LinkRun>;

/**
 * The `product_link` handler, bound to the linker it is given. With none, it
 * fails loudly, so the row stays owed and the drain reports it, rather
 * than settling a runner's link into nothing.
 */
export function productLinkHandler(
  link: ProductLinker | undefined,
): OutboxHandler<"product_link"> {
  return {
    run: async (db, payload) => {
      if (link === undefined) {
        throw new Error("product_link drained with no linker handed in");
      }
      const run = await link(db, payload.userId);
      // Over the runner's count: the debt is owed again from when the
      // count starts over. The new debt takes this row over, so the
      // settle's delete by this row's id leaves it.
      if (typeof run === "object") {
        await outboxInsert(
          db,
          oweOutbox(
            { kind: "product_link", payload: { userId: payload.userId } },
            run.until,
          ),
        );
        return;
      }
      // A bounded run that left garments unlinked owes the rest to the
      // next drain (design 232): not a failure.
      return run === "more" ? OWED_AGAIN : undefined;
    },
    context: (payload) => ({ userId: payload.userId }),
  };
}
