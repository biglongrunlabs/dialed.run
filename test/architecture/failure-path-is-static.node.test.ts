import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { attributeOf, tagOf } from "./jsx-tree";
import { elementsIn } from "./routes";
import {
  appTree,
  declarationOf,
  declaredBy,
  SourceTree,
  wordAt,
} from "./source-tree";

/**
 * Surface 2 of the Motion Doctrine's per-surface map — "Offline / error:
 * **nothing. Deliberately static.** A broken connection should not feel
 * alive. Stillness is the signal."
 *
 * It is satisfied by doing nothing, which is the problem: there is no code
 * to review and no test that fails when somebody adds a shake to a failure
 * band in eight months' time. `docs/product.md` §Forms & failure already
 * says nothing in the failure path animates; this is what makes that
 * enforceable rather than remembered.
 *
 * Read from the source rather than by rendering, because the rule is about
 * every state of every failure surface, including the ones a test would
 * have to construct. A class name is the whole of the evidence: a file
 * that writes no motion utility cannot move.
 */

/**
 * The names that make something move. `transition`/`animation` catch a
 * hand-rolled one; the rest are this lane's utilities, and `animate-` is
 * Tailwind's own namespace, which is still live even though task 113
 * cleared most of the others.
 */
const MOVES = [
  "transition",
  "animation",
  "animate-",
  "breathe",
  "tab-indicator",
  "tab-label",
  "flow-step-",
  "bracket-close-",
  "verdict-lock",
  "sheet-motion",
  "collapsing-row",
  "row-press",
  "digit-in-",
  "digit-out-",
];

/**
 * Where the product tells a runner that something failed.
 */
const FAILURE_SURFACES = [
  // The field message, the summary and the failure band.
  "src/ui/form.tsx",
  // A1 reports its failures in place since round 22 retired the import
  // status page.
  "src/modules/runs/imports/components/UploadForm.tsx",
  "src/modules/runs/strava/components/StravaCallbackResult.tsx",
  "src/modules/notifications/components/NotificationList.tsx",
];

/**
 * The one moving thing on them, and it is the doctrine's own: the brackets
 * breathe while work is in flight. `ui/form.tsx`'s `PendingLabel` draws
 * them, in `PendingWords`, for every control that waits.
 */
const PENDING = "src/ui/form.tsx PendingWords";

/**
The top-level declaration a node is written in.
*/
function holderOf(node: ts.Node): string {
  let at = node;
  while (!ts.isSourceFile(at.parent)) at = at.parent;
  const [first] = ts.isStatement(at) ? declaredBy(at) : [];
  return first?.[0] ?? "(an import)";
}

/**
 * Each move a file's code writes, by what holds it: a component, exported
 * or not, a constant it reads, or a helper.
 */
function movesIn(file: ts.SourceFile): string[] {
  return pickNodes(file, (node) => {
    const word = wordAt(node);
    return word === undefined
      ? undefined
      : MOVES.filter((move) => word.includes(move)).map(
          (move) => `${file.fileName} ${holderOf(node)}: ${move}`,
        );
  }).flat();
}

const TREE = appTree();

function movesOn(tree: SourceTree): string[] {
  return FAILURE_SURFACES.flatMap((at) => {
    const file = tree.file(at);
    return file === undefined ? [] : movesIn(file);
  }).filter((move) => !move.startsWith(`${PENDING}: `));
}

function movesOf(code: string): string[] {
  return movesOn(new SourceTree({ "src/ui/form.tsx": code })).map((move) =>
    move.replace("src/ui/form.tsx ", ""),
  );
}

/**
The classes of what a component of `ui/form.tsx` draws, and its tags.
*/
function drawnBy(name: string): { tags: string[]; classes: string[] } {
  const file = TREE.file("src/ui/form.tsx");
  const found =
    file === undefined ? undefined : declarationOf(TREE, file, name);
  const elements = found === undefined ? [] : elementsIn(found.node);
  return {
    tags: elements.map((element) => tagOf(element)),
    classes: elements.flatMap(
      (element) => attributeOf(element, "className")?.getText() ?? [],
    ),
  };
}

describe("the failure path is deliberately static", () => {
  it("found every surface it names, so nothing below is vacuous", () => {
    expect(TREE.paths).toEqual(expect.arrayContaining(FAILURE_SURFACES));
  });

  it("moves nothing on any surface that reports a failure", () => {
    expect(movesOn(TREE)).toEqual([]);
  });

  it("keeps the breathing brackets on the pending state, where they belong", () => {
    // A button's brackets sit inline either side of the words, so a wrap
    // keeps `]` after the last word. A slow link's hang outside the line.
    const written = drawnBy("PendingWords").classes.flatMap(
      (classes) => classes.match(/"[^"]*"/g) ?? [],
    );
    expect(written).toEqual([
      '"breathe absolute -translate-x-full pr-1"',
      '"breathe mr-1"',
      '"breathe absolute pl-1"',
      '"breathe ml-1"',
    ]);
    expect(drawnBy("PendingLabel").tags).toContain("PendingWords");
    // And `SubmitButton` draws none itself: it delegates, which is what
    // keeps nine controls from growing nine sets of brackets.
    expect(drawnBy("SubmitButton").tags).toContain("PendingLabel");
  });

  it.each([
    [
      "a component",
      'export function Band() { return <p className="p-2 animate-pulse" />; }',
      ["Band: animate-"],
    ],
    [
      "a component that is not exported",
      'function Words() { return <p className="row-press" />; }',
      ["Words: row-press"],
    ],
    [
      "a constant",
      "const LOOK = `sheet-motion ${x}`; export function Band() {}",
      ["LOOK: sheet-motion"],
    ],
    [
      "an arrow",
      'export const Band = () => <p style={{ transition: "all 1s" }} />;',
      ["Band: transition"],
    ],
    [
      "what draws the brackets, on anything else",
      'export function PendingLabel() { return <i className="breathe" />; }',
      ["PendingLabel: breathe"],
    ],
  ])("refuses a move in %s", (_name, code, moves) => {
    expect(movesOf(code)).toEqual(moves);
  });

  it("passes the brackets, a comment, and a class that moves nothing", () => {
    expect(
      movesOf(`// never animate-pulse
        function PendingWords() { return <i className="breathe" />; }
        const LOOK = "rounded-card border border-hairline";`),
    ).toEqual([]);
  });
});
