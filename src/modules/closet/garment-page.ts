import type { Units } from "../../lib/contracts";

interface GarmentLoaderContext {
  params: { itemId: string };
}

/**
 * The loader for a garment's detail and edit pages: the piece, the viewer's
 * units and the bell's state together. The session is asked for before it,
 * in each route's `beforeLoad`. The reads are handed in, so a test can
 * import this file.
 */
export function garmentLoader<Detail, Bell>(
  readDetail: (itemId: string) => Promise<Detail>,
  readUnits: () => Promise<Units>,
  readBell: () => Promise<Bell>,
): (
  context: GarmentLoaderContext,
) => Promise<{ detail: Detail; units: Units; bell: Bell }> {
  return async ({ params }) => {
    const [detail, units, bell] = await Promise.all([
      readDetail(params.itemId),
      readUnits(),
      readBell(),
    ]);
    return { detail, units, bell };
  };
}
