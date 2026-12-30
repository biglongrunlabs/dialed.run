/**
 * What the web's blur answers, for the iPhone app's to answer too (PLAT-06,
 * #1992; design 423): where a face's box is grown to, what a tap covers and
 * undoes, and what each region is reduced to.
 *
 * The inputs are the edges: a box over each side of the photo and one wholly
 * off it, a tap exactly on a spot's edge, two spots that overlap, and photos
 * whose sides do not divide evenly.
 */
import { fitWithin } from "../../src/lib/photo-pipeline";
import { coveredBlocks } from "../../src/modules/safety/blur/paint";
import {
  afterCell,
  afterTap,
  BLUR_CELLS,
  cellRegion,
  clamped,
  isCellBlurred,
  padded,
  tapRegion,
  type BlurRegion,
  type Region,
} from "../../src/modules/safety/blur/regions";

type Json =
  string | number | boolean | readonly Json[] | { readonly [name: string]: Json };
type Vector = Readonly<Record<string, Json | undefined>>;

const PHOTOS = [
  { width: 2048, height: 1365 },
  { width: 1001, height: 1999 },
];

const BOXES: readonly Region[] = [
  { x: 400, y: 300, width: 200, height: 260 },
  { x: 100.5, y: 200.25, width: 33.3, height: 41.7 },
  { x: -20, y: -10, width: 60, height: 60 },
  { x: 990, y: 1350, width: 90, height: 30 },
  { x: 3000, y: 10, width: 50, height: 50 },
  { x: 10, y: -80, width: 40, height: 60 },
  // Off the photo until it is grown.
  { x: 200, y: -50, width: 60, height: 50 },
  { x: 500, y: 500, width: 0, height: 40 },
  { x: 500, y: 500, width: 600, height: 20 },
];

const shape = ({ x, y, width, height }: Region): Json => ({
  x,
  y,
  width,
  height,
});

const orNothing = (region: Region | undefined): Json | undefined =>
  region && shape(region);

const marks = (regions: readonly BlurRegion[]): Json =>
  regions.map((region) => ({
    region: shape(region),
    source: region.source,
  }));

const spot = (x: number, y: number): BlurRegion => ({
  x,
  y,
  width: 100,
  height: 100,
  source: "tapped",
});

const FACE: BlurRegion = {
  x: 300,
  y: 300,
  width: 100,
  height: 100,
  source: "detected",
};

const face = (x: number, y: number, size = 100): BlurRegion => ({
  x,
  y,
  width: size,
  height: size,
  source: "detected",
});

/**
 * Each tap, on what is already there: none, a face, a spot at each edge and
 * just past it, a face's grown edge and just past it, a face hanging off the
 * photo, and the smallest of those that overlap, or the later of two alike.
 */
const TAPS: readonly {
  readonly before: readonly BlurRegion[];
  readonly x: number;
  readonly y: number;
}[] = [
  { before: [], x: 700, y: 610.5 },
  { before: [], x: 0, y: 0 },
  { before: [FACE], x: 350, y: 350 },
  { before: [spot(100, 100)], x: 100, y: 200 },
  { before: [spot(100, 100)], x: 200, y: 100 },
  { before: [spot(100, 100)], x: 99.5, y: 150 },
  { before: [spot(100, 100)], x: 200.5, y: 150 },
  { before: [spot(100, 100)], x: 150, y: 99.5 },
  { before: [spot(100, 100)], x: 150, y: 200.5 },
  { before: [spot(100, 100), FACE, spot(150, 150)], x: 175, y: 175 },
  { before: [spot(150, 150), spot(100, 100), FACE], x: 225, y: 225 },
  { before: [FACE], x: 417.5, y: 282.5 },
  { before: [FACE], x: 418, y: 350 },
  // A small face in a large one, marked first and last.
  { before: [face(330, 330, 20), FACE], x: 340, y: 340 },
  { before: [FACE, face(330, 330, 20)], x: 340, y: 340 },
  // The spot is larger than the face was found, and smaller than it is drawn.
  { before: [FACE, { ...spot(290, 290), width: 120, height: 120 }], x: 350, y: 350 },
  // Most of the face is off the photo, so what shows of it is the smaller.
  { before: [face(-80, 0), spot(0, 0)], x: 10, y: 50 },
  { before: [face(5000, 5000)], x: 5050, y: 5050 },
  { before: [FACE, FACE, spot(350, 350)], x: 310, y: 310 },
];

/**
 * What a cell may hold, on a photo whose thirds are whole: a face, one whose
 * middle is exactly on two lines, two faces in one cell, one over the edge,
 * one off the photo, the runner's taps, and a blur of the whole cell.
 */
const NINTHS = { width: 900, height: 600 };
const HELD: readonly (readonly BlurRegion[])[] = [
  [],
  [face(100, 50)],
  [face(250, 150)],
  [face(20, 20, 60), face(120, 60, 60), face(700, 450)],
  [face(-60, 20)],
  [face(850, 560)],
  [face(5000, 5000)],
  [spot(300, 200)],
  [
    face(400, 250),
    { ...cellRegion(4, NINTHS.width, NINTHS.height), source: "tapped" },
    spot(410, 260),
  ],
];

/**
 * A photo's sides: under the cap, on it, over it either way up, a half pixel
 * to round, and one so thin its short side would come to nothing.
 */
const SIDES = [
  [1200, 800],
  [2048, 2048],
  [4032, 3024],
  [3024, 4032],
  [8064, 6048],
  [4096, 2049],
  [20_000, 3],
];

export function photoVectors(): Readonly<Record<string, readonly Vector[]>> {
  const inEachPhoto = (
    answer: (width: number, height: number) => readonly Vector[],
  ): readonly Vector[] =>
    PHOTOS.flatMap(({ width, height }) =>
      answer(width, height).map((vector) => ({
        photo: { width, height },
        ...vector,
      })),
    );
  return {
    fitWithin: SIDES.map(([width = 0, height = 0]) => ({
      photo: { width, height },
      out: { ...fitWithin(width, height, 2048) },
    })),
    padded: BOXES.map((box) => ({ box: shape(box), out: shape(padded(box)) })),
    clamped: inEachPhoto((width, height) =>
      BOXES.map((box) => ({
        box: shape(box),
        out: orNothing(clamped(box, width, height)),
      })),
    ),
    tapRegion: inEachPhoto((width, height) => [
      { point: { left: 700, top: 610.5 }, out: shape(tapRegion(700, 610.5, width, height)) },
    ]),
    afterTap: inEachPhoto((width, height) =>
      TAPS.map(({ before, x, y }) => ({
        before: marks(before),
        point: { left: x, top: y },
        out: marks(afterTap(before, x, y, width, height)),
      })),
    ),
    cells: inEachPhoto((width, height) =>
      BLUR_CELLS.map((name, index) => ({
        name,
        index,
        region: shape(cellRegion(index, width, height)),
      })),
    ),
    afterCell: [NINTHS, ...PHOTOS].flatMap(({ width, height }) =>
      HELD.flatMap((before) =>
        BLUR_CELLS.map((_name, index) => ({
          photo: { width, height },
          before: marks(before),
          index,
          isCovered: isCellBlurred(before, index, width, height),
          out: marks(afterCell(before, index, width, height)),
        })),
      ),
    ),
    coveredBlocks: inEachPhoto((width, height) =>
      BOXES.flatMap((box) =>
        (["detected", "tapped"] as const).map((source) => {
          const covered = coveredBlocks({ ...box, source }, width, height);
          return {
            box: shape(box),
            source,
            out: orNothing(covered),
            columns: covered?.columns,
            rows: covered?.rows,
          };
        }),
      ),
    ),
  };
}
