import { Drawing, type Tag } from "./drawing";
import type { SourceTree } from "./source-tree";

/**
 * What the two h1 checks share: `one-h1-per-route.node.test.ts` (each screen
 * has exactly one heading) and `one-h1-per-component.node.test.ts` (no
 * component's tree has two).
 *
 * A pushed page's heading stands in for its screen's (Round 54 · 164.3):
 * the screen stays mounted under the page, `hidden`, so its own h1 is not
 * exposed while the page's is. Both scans read source, not what is
 * exposed, so they are told: the push frame's file is not followed. What
 * is exposed is counted where it can be, in the dom tests of the screens
 * that push: test/modules/attach-kit.dom.test.tsx ("draws the pushed page
 * in A2's place…") and test/modules/verdict-form.dom.test.tsx (the
 * specifics page's test) each assert exactly one exposed level-1 heading
 * while pushed.
 */
export const STANDS_IN_FOR_THE_SCREEN: ReadonlySet<string> = new Set([
  "src/modules/feed/attach/components/PushPage.tsx",
]);

/**
 * F laid in a sheet (#1106): the sheet's title is its heading, and F draws
 * no h1 there, so A2, which opens it over an empty closet, keeps its one.
 * Not followed for the same reason as a pushed page; what is exposed is
 * counted in test/closet/add-piece.dom.test.tsx ("draws no heading, back
 * link or bell at the paste…") and test/modules/attach-kit.dom.test.tsx
 * (the empty closet's sheet).
 */
export const HEADED_BY_ITS_SHEET: ReadonlySet<string> = new Set([
  "src/modules/closet/components/AddPieceSheet.tsx",
]);

/**
 * Two headings that never render together, for a reason the source does
 * not say where this scan can read it: a component given two slots (its
 * children and a prop) that draws one or the other. Each names why, and each must
 * still be two, so a stale entry fails rather than lingering.
 */
export const EXCLUSIVE: ReadonlyMap<string, string> = new Map([
  [
    "src/routes/account/$section.tsx#AccountSectionRoute",
    "AccountUnlessBehindOnTerms draws its `behind` page for a runner behind on the terms, and its children otherwise, so one of the two PickedSubPages",
  ],
  [
    "src/routes/auth/signup.tsx#SignupPage",
    "SignUpClosedHere draws its own panel when the region is closed, and its children (the form's panel) only when it is open",
  ],
]);

/**
 * Whether neither scan follows into `path`.
 */
function isNotFollowed(path: string): boolean {
  return STANDS_IN_FOR_THE_SCREEN.has(path) || HEADED_BY_ITS_SHEET.has(path);
}

/**
 * The headings a tag draws. `<Page>` is counted where it is used and never
 * followed: it writes its h1 only when given a title, and run detail wears
 * one with none and writes its own.
 */
export function headingsAt({
  name,
  attributes,
  component,
  at,
}: Tag): string[] | undefined {
  if (name === "h1") return [`${at} <h1>`];
  const file = component?.file.fileName;
  const isPage =
    file === undefined
      ? name === "Page"
      : component?.name === "Page" && file.startsWith("src/ui/");
  if (isPage) {
    const isTitled = attributes.properties.some(
      (one) => one.name?.getText() === "title",
    );
    return isTitled ? [`${at} <Page title>`] : [];
  }
  return file !== undefined && isNotFollowed(file) ? [] : undefined;
}

/**
Every component's headings, the most it can draw at once.
*/
export function headingsOf(tree: SourceTree): Drawing {
  return new Drawing(tree, { read: headingsAt, way: "most" });
}
