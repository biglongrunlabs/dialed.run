import { describe, expect, it } from "vitest";

import { isInstrumented, repoPath, withoutComments } from "./source-text";

/**
 * Every page a runner must be signed in for asks before it reads (#2267).
 *
 * A read that needs a session throws without one, and a loader that let it
 * answered 500 ("our end failed") where the runner should have been sent
 * to Log in and back. Eight routes did, and one more did sometimes: it
 * started a read beside its check, so whichever failed first decided.
 *
 * A route that draws the bell is a signed-in page. The legal pages draw it
 * too, through `LegalPage` and `OpenSourcePage`, and are open to anyone, so
 * they are not in this set. A page with no bell (onboarding's steps) is in
 * it for naming a gate. The Desk has a gate of its own
 * (`operatorOrNotFound`, on `/desk`).
 *
 * Read as text: a route cannot be imported by a test.
 */
const routeSources: Record<string, string> = import.meta.glob(
  "../../src/routes/**/*.tsx",
  { query: "?raw", import: "default", eager: true },
);

/**
 * What a route does first, from its `beforeLoad` where it has one, else
 * its `loader`: nothing under it runs until that has answered.
 */
const ASKS_FIRST = [
  /\bbeforeLoad: \(\{ location \}\) => requireSession\(location\)/u,
  /\bbeforeLoad: \(\{ location \}\) => viewerContext\(getSession, location\)/u,
  /\bbeforeLoad: async \(\{ location \}\) => (?:\(\{\s*\w+: |\{\s*)requireSignedIn\(await getSession\(\), location\)/u,
  /\bbeforeLoad: async \(\{[\w\s,]*\blocation\b[\w\s,]*\}\) => \{\s*const context = await viewerContext\(getSession, location\)/u,
  /\bloader: async \(\{[\w\s,:]*\blocation\b[\w\s,:]*\}\) => \{\s*(?:const session = )?await requireSession\(location\)/u,
  /\bloader: garmentLoader\(\s*requireSession,/u,
];

function doesAskFirst(source: string): boolean {
  return ASKS_FIRST.some((shape) => shape.test(source));
}

/**
A page that draws the bell, or one without it that names a gate.
*/
function isSignedIn(source: string): boolean {
  return /<BelledLayout|\b(?:requireSession|requireSignedIn|viewerContext)\b/u.test(
    source,
  );
}

const signedInRoutes = Object.entries(routeSources)
  .filter(([, source]) => !isInstrumented(source))
  .map(([path, source]) => [repoPath(path), withoutComments(source)] as const)
  .filter(([, source]) => isSignedIn(source));

describe("every signed-in route asks for the session before it reads", () => {
  it("finds the routes", () => {
    const paths = signedInRoutes.map(([path]) => path);
    expect(paths.length).toBeGreaterThanOrEqual(33);
    expect(paths).toContain("src/routes/runs/index.tsx");
    expect(paths).toContain("src/routes/notifications/index.tsx");
    expect(paths).toContain("src/routes/closet/edit.$itemId.tsx");
    expect(paths).toContain("src/routes/onboarding/taplist.tsx");
  });

  it.each(signedInRoutes)("%s", (_path, source) => {
    expect(doesAskFirst(source)).toBe(true);
  });

  it("refuses a loader that reads beside its check, or with none", () => {
    expect(doesAskFirst("loader: async () => bellStateFn(),")).toBe(false);
    expect(
      doesAskFirst(
        "loader: async ({ location }) => { await Promise.all([requireSession(location), bellStateFn()]); }",
      ),
    ).toBe(false);
    expect(
      doesAskFirst(
        "loader: async (context) => { await Promise.all([page(context), nearbyFn()]); }",
      ),
    ).toBe(false);
  });
});
