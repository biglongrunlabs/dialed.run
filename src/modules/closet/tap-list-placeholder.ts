/**
 * The tap list's placeholder test, on its own so that garment detail's
 * link read (`garment-link.ts`) can ask it without importing `tap-list.ts`,
 * which imports `service.ts`, which imports `garment-link.ts`.
 */
import { tapList } from "./tap-list-data";

/**
 * Whether a row still carries the name the tap list gave it, which is what a
 * brand-only name leaves behind (P2.5 rule 04). Only this tells "Smartwool,
 * no model" from "Smartwool Merino 150", so the first joins the shared brands
 * and never makes a product named after a placeholder.
 */
export function isTapListPlaceholder(
  row: Readonly<{ category: string; name: string }>,
): boolean {
  return tapList().some(
    ({ garment }) =>
      garment.category === row.category && garment.name === row.name,
  );
}
