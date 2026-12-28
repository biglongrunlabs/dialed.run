import type { Units } from "../../lib/contracts";

interface GarmentLoaderContext<Location> {
  params: { itemId: string };
  location: Location;
}

/**
 * The loader for a garment's detail and edit pages: the session gate, then
 * the piece, the viewer's units and the bell's state together. All of it
 * waits for the gate: a signed-out visitor is sent to log in, and a read
 * would otherwise race that redirect with an error. The gate and reads are
 * handed in, so a test can import this file.
 */
export function garmentLoader<Location, Detail, Bell>(
  gate: (location: Location) => Promise<unknown>,
  readDetail: (itemId: string) => Promise<Detail>,
  readUnits: () => Promise<Units>,
  readBell: () => Promise<Bell>,
): (
  context: GarmentLoaderContext<Location>,
) => Promise<{ detail: Detail; units: Units; bell: Bell }> {
  return async ({ params, location }) => {
    await gate(location);
    const [detail, units, bell] = await Promise.all([
      readDetail(params.itemId),
      readUnits(),
      readBell(),
    ]);
    return { detail, units, bell };
  };
}
