import { createHash } from "node:crypto";

import type { SliceRow } from "../../src/modules/ops/public-web/og/card-assets";

/**
 * How `scripts/card-fonts.ts` cuts a face into slices (#966, design 343): what a test can hold of it, apart from the
 * downloads and the tools.
 */

/**
 * The most characters one slice holds: about 250 kB of a CJK face, a
 * fraction of a smaller script's whole face.
 */
export const SLICE_CODEPOINTS = 1000;

/**
 * The widest run of codepoints a face lacks that a slice spans. Wider,
 * and the slice ends, so a slice's span covers little its face does not
 * hold, and a character outside every face finds no slice to read.
 */
export const SLICE_GAP = 64;

/**
 * A face's codepoints cut into slices, each a row of the table
 * (`SliceRow`: the first codepoint, then its runs and gaps): at most
 * `SLICE_CODEPOINTS` of the face's characters, ended early at a gap wider
 * than `SLICE_GAP`.
 */
export function sliceCodepoints(codepoints: readonly number[]): SliceRow[] {
  const sorted = [...new Set(codepoints)].toSorted((a, b) => a - b);
  const slices: number[][] = [];
  let last = -Infinity;
  for (const codepoint of sorted) {
    const slice = slices.at(-1);
    if (
      slice === undefined ||
      slice.length === SLICE_CODEPOINTS ||
      codepoint - last > SLICE_GAP
    ) {
      slices.push([codepoint]);
    } else {
      slice.push(codepoint);
    }
    last = codepoint;
  }
  return slices.map((slice) => rowOf(slice));
}

/**
A slice's codepoints, in order, as its row: the first, then its runs and gaps.
*/
function rowOf(slice: readonly number[]): SliceRow {
  const [first = 0, ...rest] = slice;
  const lengths: number[] = [];
  let runStart = first;
  let last = first;
  for (const codepoint of rest) {
    if (codepoint > last + 1) {
      lengths.push(last + 1 - runStart, codepoint - last - 1);
      runStart = codepoint;
    }
    last = codepoint;
  }
  return [first, ...lengths, last + 1 - runStart];
}

/**
 * A face's name in the table and in its keys: its own, then a hash of
 * everything that decides its files (`cut`: the pinned source, the tool and
 * its options, the slices). A face cut any other way gets another name, so
 * its files never replace the ones an older Worker reads (#1674).
 */
export function cutName(name: string, cut: unknown): string {
  const hash = createHash("sha256").update(JSON.stringify(cut)).digest("hex");
  return `${name}-${hash.slice(0, 8)}`;
}

/**
One face's row of the table: its name, its language if it has one, and its slices.
*/
export interface FaceRow {
  name: string;
  locale?: string;
  slices: SliceRow[];
}
