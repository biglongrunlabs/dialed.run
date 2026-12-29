import {
  extractedProductSchema,
  storedFieldSchemas,
  validExtracted,
  type ExtractedProduct,
} from "../../lib/contracts";
import { textUpTo } from "../../lib/sized";
import { MAX_BYTES } from "./bounds";

/**
 * One string field off an object of unknown shape.
 *
 * **Per field, deliberately.** Every rung reads JSON from a page we do not
 * control. Parsing a node as one object means a shop publishing `title: 42`
 * loses its vendor and description too; asking for one field at a time drops
 * the bad value and keeps the rest.
 */
export function textAt(source: unknown, key: string): string | undefined {
  return typeof source !== "object" || source === null
    ? undefined
    : textUpTo(MAX_BYTES).safeParse(Reflect.get(source, key)).data;
}

/**
 * Read from the schema: a field listed there and forgotten here would be one
 * the ladder silently never passes on.
 */
const FIELDS = Object.keys(extractedProductSchema().shape);

/**
 * Assembling what a rung found.
 *
 * A rung that found nothing must say *nothing* rather than hand back an
 * empty object: `isHoldingPage` reads any object as a declared product. A
 * field that fails its own schema is dropped here (SA-L17,
 * `validExtracted`), so a bad value from one rung leaves the field blank for
 * the next. `stored` is `validExtracted`'s, for a page of many products.
 */
export function someExtracted(
  fields: Readonly<Partial<Record<keyof ExtractedProduct, unknown>>>,
  stored = storedFieldSchemas(),
): ExtractedProduct | undefined {
  const found = validExtracted(fields, stored);
  return Object.keys(found).length > 0 ? found : undefined;
}

/**
 * Fill the blanks in `into` from `from`, and say how many landed.
 *
 * This is "best data wins **per field**", the ladder's rule: a page whose
 * JSON-LD gives a name but no image still takes the image from a later rung.
 * A field already filled is never overwritten, because the ladder runs
 * best-first and the model runs after it.
 */
export function fillBlanksFrom(
  into: ExtractedProduct,
  from: Readonly<ExtractedProduct>,
): number {
  let filled = 0;
  for (const key of FIELDS) {
    if (Reflect.get(into, key) !== undefined) continue;
    const value: unknown = Reflect.get(from, key);
    if (value === undefined) continue;
    Reflect.set(into, key, value);
    filled += 1;
  }
  return filled;
}
