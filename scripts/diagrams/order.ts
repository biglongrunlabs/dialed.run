/**
 * The site's reading order (#2429): every view sits in a numbered group's
 * folder and has an `order` of its own there, a recovery view sits in its
 * group's own folder for them, and every view can be reached from `index`
 * by links alone. `orderProblems` says where a model breaks that. How a new
 * view picks its place is in skill `architecture-diagrams`.
 *
 * Pure: the views come from LikeC4 in `scripts/diagrams/model.ts`.
 */

/**
 * One view's place, as LikeC4 computes it.
 */
export interface ViewPlace {
  readonly id: string;
  /**
  The folders it is in, outermost first; none for a view at the root.
  */
  readonly folders: readonly string[];
  readonly order: number | undefined;
  /**
  The views it links to: from a step, an element or its description.
  */
  readonly links: readonly string[];
}

/**
 * The view the site opens on (`landingPage` in `likec4.config.json`).
 */
export const START = "index";

/**
 * The folder, inside a group, that holds the group's recovery views.
 */
export const RECOVERY_FOLDER = "When a step is lost";

const GROUP = /^(\d+)\. \S/u;

function placeProblems(view: ViewPlace): string[] {
  const [group, ...inside] = view.folders;
  if (group === undefined) return ["is in no folder"];
  const problems: string[] = [];
  if (!GROUP.test(group)) {
    problems.push(`is in "${group}", which is not a numbered group`);
  }
  const inner = inside.join(" / ");
  if (inner !== "" && inner !== RECOVERY_FOLDER) {
    problems.push(
      `is in "${group} / ${inner}": inside a group the only folder is "${RECOVERY_FOLDER}" (a "/" in a title makes a folder too)`,
    );
  }
  if (inner !== RECOVERY_FOLDER && view.id.endsWith("Recovery")) {
    problems.push(`is a recovery view outside "${RECOVERY_FOLDER}"`);
  }
  if (view.order === undefined) problems.push("has no order");
  return problems;
}

/**
 * Each view that shares a key with one before it, with that first view.
 */
function repeats(
  views: readonly ViewPlace[],
  keyOf: (view: ViewPlace) => string | undefined,
): { view: ViewPlace; first: ViewPlace }[] {
  const seen = new Map<string, ViewPlace>();
  const found: { view: ViewPlace; first: ViewPlace }[] = [];
  for (const view of views) {
    const key = keyOf(view);
    if (key === undefined) continue;
    const first = seen.get(key);
    if (first === undefined) seen.set(key, view);
    else found.push({ view, first });
  }
  return found;
}

function reachedFrom(start: string, views: readonly ViewPlace[]): Set<string> {
  const linksOf = new Map(views.map((view) => [view.id, view.links]));
  const reached = new Set<string>();
  const visit = (id: string): void => {
    if (reached.has(id)) return;
    reached.add(id);
    const links = linksOf.get(id) ?? [];
    for (const link of links) visit(link);
  };
  visit(start);
  return reached;
}

/**
 * One line per problem, each naming the view.
 */
export function orderProblems(views: readonly ViewPlace[]): string[] {
  const reached = reachedFrom(START, views);
  // One view for each group's name, so a repeated number is two names.
  const groups = Array.from(
    new Map(views.map((view) => [view.folders[0], view])),
    ([, view]) => view,
  );
  return [
    ...views.flatMap((view) =>
      placeProblems(view).map((problem) => `${view.id} ${problem}`),
    ),
    ...repeats(views, (view) =>
      view.order === undefined
        ? undefined
        : [...view.folders, String(view.order)].join("/"),
    ).map(
      ({ view, first }) =>
        `${view.id} has order ${String(view.order)}, as ${first.id} does in the same folder`,
    ),
    ...repeats(groups, (view) => GROUP.exec(view.folders[0] ?? "")?.[1]).map(
      ({ view, first }) =>
        `"${view.folders[0] ?? ""}" (${view.id}) and "${first.folders[0] ?? ""}" (${first.id}) share a number`,
    ),
    ...views
      .filter((view) => !reached.has(view.id))
      .map((view) => `${view.id} is not reached from ${START} by links`),
  ];
}
