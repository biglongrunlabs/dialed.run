/**
 * The fibres a composition names, taught to the model as examples and
 * **never used as a filter**: a list cannot contain the trade names shops
 * invent, so a gate would drop `100% Primeflex`. Without the hint, models
 * called `Coreloft™ 80` and `decoration` materials.
 *
 * Brand names in ordinary use as fibres (lycra, cordura, tencel) are
 * included, because product pages write them.
 */
const FIBRES = [
  "acrylic",
  "alpaca",
  "bamboo",
  "cashmere",
  "cordura",
  "cotton",
  "cupro",
  "down",
  "elastane",
  "hemp",
  "linen",
  "lycra",
  "lyocell",
  "merino",
  "modal",
  "mohair",
  "nylon",
  "polyamide",
  "polyester",
  "polypropylene",
  "polyurethane",
  "rayon",
  "silk",
  "spandex",
  "tencel",
  "viscose",
  "wool",
] as const;

/**
The vocabulary, for the prompt and for the eval's review column.
*/
export function knownFibres(): readonly string[] {
  return FIBRES;
}
