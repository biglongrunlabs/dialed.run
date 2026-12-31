/**
 * `npx tsx scripts/ios-golden-vectors.ts`: writes the vectors the iOS app's
 * Swift tests replay (PLAT-14, #1961; design 381). Run it when
 * `test/architecture/ios-golden-vectors.node.test.ts` says they are stale,
 * then make the Swift answer as they do.
 *
 * What they hold is decided in `scripts/ios/golden-vectors.ts`. It also writes
 * the photo limits the app sends within (`scripts/ios/photo-limits.ts`).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { GOLDEN_FOLDER, goldenFiles } from "./ios/golden-vectors";
import { PHOTO_LIMITS, photoLimits } from "./ios/photo-limits";

mkdirSync(GOLDEN_FOLDER, { recursive: true });
for (const [name, text] of goldenFiles()) {
  writeFileSync(path.join(GOLDEN_FOLDER, name), text);
  console.log(`wrote ${path.join(GOLDEN_FOLDER, name)}`);
}
mkdirSync(path.dirname(PHOTO_LIMITS), { recursive: true });
writeFileSync(PHOTO_LIMITS, photoLimits());
console.log(`wrote ${PHOTO_LIMITS}`);
