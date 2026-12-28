import type { JSX, ReactNode } from "react";

import type { FabricPart } from "../../../lib/contracts";
import { Dotted, Mono } from "../../../ui";

/**
 * What a garment is made of (§AG), on **garment detail only**: in the grid
 * it would bury the range, the number that decides what you wear.
 *
 * **The values are the brand's own text.** No renaming a fibre, reordering
 * or summing to 100: this formats and never interprets, and a part with no
 * percentage prints its material alone.
 *
 * Numbers are deliberately **not** mono: mono means a sensor or a clock
 * measured it, and a percentage on a label is a claim.
 */
export interface Composition {
  /**
   * `products.fabric_composition`: copied from the page exactly, or the
   * value of a correction that was applied.
   */
  readonly verbatim: string | undefined;
  /**
  `products.fabric_parts`, parsed.
  */
  readonly parts: readonly FabricPart[];
  /**
   * Whose label it is. The footer is omitted rather than guessing.
   */
  readonly brand: string | undefined;
}

/**
`87% polyester` for each material, or `nylon` when the label gave no split.
*/
function materialsOf(part: FabricPart): string[] {
  return part.materials.map((material) =>
    material.pct === undefined
      ? material.material
      : `${String(material.pct)}% ${material.material}`,
  );
}

/**
 * Whether there is a block to draw. The detail page asks first: with
 * nothing to show there is no section, and WRONG? stands alone.
 */
export function hasComposition(
  composition: Pick<Composition, "parts" | "verbatim">,
): boolean {
  return composition.parts.length > 1 || composition.verbatim !== undefined;
}

/**
 * §AG rule 01, and it is a three-way rather than a two-way: more than one
 * part gives labelled rows in the brand's order; otherwise the verbatim
 * line; both absent gives **no block at all**, not an "Unknown" row.
 *
 * "Both absent" includes a single unlabelled part, which is what one-line
 * compositions arrive as — `parts` carrying one entry and `verbatim`
 * carrying the same sentence better.
 */
export function CompositionBlock({
  composition,
  source,
  wrong,
}: Readonly<{
  composition: Composition;
  /**
   * The site it was read from, when it was. The kicker names it, since a
   * runner cannot override a composition and should know whose it is.
   */
  source?: string | undefined;
  /**
   * §AG's WRONG? ›, at the end of the "As labelled by" line, when the
   * piece is a shared product a runner can correct (R-74).
   */
  wrong?: ReactNode;
}>): JSX.Element {
  const { verbatim, parts, brand } = composition;
  const hasLabelledParts = parts.length > 1;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="m-0 text-muted">
        {source === undefined ? (
          <Mono step="xs">Made of</Mono>
        ) : (
          <Mono step="xs">
            <Dotted parts={["Composition", "from"]} />{" "}
            <span className="normal-case">{source}</span>
          </Mono>
        )}
      </h2>
      {/* No gap: "As labeled by" sits tight under what it credits. */}
      <div data-part="credited" className="flex flex-col">
        {hasLabelledParts ? (
          // A part with no label keeps the value column.
          <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2">
            {parts.map((part, index) => (
              <div
                // The index: the brand's order is never sorted or filtered,
                // and a key from the label would collide on two "PANELS"
                // rows.
                key={index}
                className="col-span-2 grid grid-cols-subgrid items-baseline"
              >
                {part.part === undefined ? undefined : (
                  <dt className="m-0 text-muted">
                    <Mono step="xs">{part.part}</Mono>
                  </dt>
                )}
                <dd className="col-start-2 m-0 text-body">
                  <Dotted parts={materialsOf(part)} />
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="m-0 text-body">{verbatim}</p>
        )}
        {brand === undefined && wrong === undefined ? undefined : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {brand === undefined ? undefined : (
              <p className="m-0 text-muted">
                <Mono step="xs">As labeled by {brand}</Mono>
              </p>
            )}
            {wrong}
          </div>
        )}
      </div>
    </section>
  );
}
