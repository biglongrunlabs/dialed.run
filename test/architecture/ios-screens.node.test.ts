/**
 * **Every web route has a place in the iOS app** (design 401, FEAT-01;
 * `docs/ios/workplan/08-screens.md`). `ios/parity/screens.json` is the
 * ledger: each screen, whether the app builds it or opens the web page, the
 * package that builds it and the first build that has it. The app's
 * hand-off table is generated from the same file.
 *
 * **Default-deny.** A route file with no row fails until someone classes it,
 * and which class is a product call when the plan's rule does not settle it:
 *
 * - every file under `src/routes/` is a screen's or is left out with a
 *   reason, and every file a row names exists;
 * - a native screen is built by a package that owns a Swift module, and a
 *   friends screen by a package in the friends cut;
 * - the friends screens are pinned below, because D-251 and D-279 set them;
 * - a shipped screen names a Swift type that exists;
 * - the app can open the website's page of every screen it does not have yet;
 * - the plan's tables say what the ledger says.
 *
 * In the `node` project because it reads the files from disk.
 *
 * Read as text: no Swift parser is installed here, and each row of the plan's
 * tables is one line. The ledger is parsed.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { IOS, swift, swiftFiles, walk, type SourceFile } from "./ios-source";
import { codeOnly } from "./source-text";

const ROUTES = "src/routes";
const PLAN = "docs/ios/workplan/08-screens.md";

const routeSchema = z.strictObject({
  file: z.string().min(1),
  /**
  The page's URL, with a `$section` route's section filled in; left out when the file has no page of its own.
  */
  path: z.string().startsWith("/").optional(),
});

const common = {
  id: z.string().regex(/^[a-z][a-z-]*$/u),
  screen: z.string().min(1),
  routes: z.array(routeSchema),
};

/**
The package that builds the screen first, then any that add to it.
*/
const native = {
  ...common,
  class: z.literal("native"),
  note: z.string().min(1).optional(),
  packages: z.array(z.string()).min(1),
  cut: z.enum(["friends", "ios-v1"]),
};

const openSchema = z.strictObject({ ...native, status: z.literal("open") });
const shippedSchema = z.strictObject({
  ...native,
  status: z.literal("shipped"),
  swiftType: z.string().min(1),
});
const webSchema = z.strictObject({
  ...common,
  class: z.literal("web"),
  reason: z.string().min(1),
  cut: z.literal("web"),
});
const screenSchema = z.union([openSchema, shippedSchema, webSchema]);

/**
Route files that are no screen. A name that ends in `/` is a whole folder.
*/
const excludedSchema = z.strictObject({
  files: z.string().min(1),
  reason: z.string().min(1),
});

const ledgerSchema = z.strictObject({
  screens: z.array(screenSchema),
  excluded: z.array(excludedSchema),
});

type Screen = z.infer<typeof screenSchema>;
type Ledger = z.infer<typeof ledgerSchema>;

/**
D-251's core loop and D-279's photos. Changing this list is the owner's call.
*/
const FRIENDS_SCREENS = [
  "log-in",
  "sign-out",
  "health-pre-prompt",
  "runs-ready",
  "first-run-wait",
  "attach-kit",
  "category-sheet",
  "verdict",
  "specifics",
  "photo-blur",
  "closet",
  "piece-detail",
  "piece-photo-edit",
  "add-by-link",
  "piece-photo",
  "following",
  "your-conditions",
  "entry",
  "entry-photo-delete",
  "entry-photo",
  "call",
];

/**
A page no other links to: a runner is sent its address, and it opens in the browser.
*/
const SHARED_LINK = "a shared link";

/**
Where a runner gets to a page the app does not open by itself: a page of the website that leads to it, by a link or by the bars around it, and that the app does open. A page the app opens is not listed.
*/
const REACHED_FROM: Readonly<Record<string, string>> = {
  "/join": "/",
  "/account/request-access": "/auth/signup",
  "/account/check-email": "/auth/signup",
  "/account/username": "/onboarding/settings",
  "/onboarding/calibrate": "/",
  "/onboarding/taplist": "/",
  "/onboarding/name": "/",
  "/onboarding/done": "/",
  "/runs/manual": "/runs/new",
  "/runs/$runId": "/runs",
  "/runs/backlog": "/runs",
  "/feed/pieces/$entryId": "/runs",
  "/feed/entry/$entryId": "/runs",
  "/feed/u/$handle": "/feed/search",
  "/@{$handle}": SHARED_LINK,
  "/kit/$entryId": SHARED_LINK,
  "/closet/$itemId": "/closet/new",
  "/closet/edit/$itemId": "/closet/new",
  "/closet/drafts/$draftId": "/closet/new",
  "/safety/blocked": "/onboarding/settings",
  "/notifications": "/runs",
  "/onboarding/settings/units": "/onboarding/settings",
  "/onboarding/settings/sharing": "/onboarding/settings",
  "/account/sign-in": "/onboarding/settings",
  "/account/email": "/onboarding/settings",
  "/account/password": "/onboarding/settings",
  "/account/notifications": "/onboarding/settings",
};

const plan = readFileSync(PLAN, "utf8");

/**
What the plan says about packages: the cut of each, and which own a module.
*/
interface Packages {
  readonly cuts: ReadonlyMap<string, string>;
  readonly owners: ReadonlySet<string>;
}

function doesCover(excluded: string, file: string): boolean {
  return excluded.endsWith("/") ? file.startsWith(excluded) : file === excluded;
}

function routeProblems(
  ledger: Ledger,
  files: readonly string[],
): readonly string[] {
  const claimed = new Set(
    ledger.screens.flatMap((screen) => screen.routes.map(({ file }) => file)),
  );
  const isExcluded = (file: string): boolean =>
    ledger.excluded.some((row) => doesCover(row.files, file));
  return [
    ...files
      .filter((file) => !claimed.has(file) && !isExcluded(file))
      .map((file) => `${file} has no place in the ledger`),
    ...files
      .filter((file) => claimed.has(file) && isExcluded(file))
      .map((file) => `${file} is a screen's and also left out`),
    ...[...claimed]
      .filter((file) => !files.includes(file))
      .map((file) => `${file} is in the ledger and does not exist`),
    ...ledger.excluded
      .filter((row) => files.every((file) => !doesCover(row.files, file)))
      .map((row) => `${row.files} is left out and does not exist`),
  ];
}

/**
The URL a route file answers, as TanStack's file names say it.
*/
function pathOf(file: string): string | undefined {
  if (file === "__root.tsx") return undefined;
  const page = file
    .replace(/\.tsx?$/u, "")
    .replace(/(?:^|[./])index$/u, "")
    .replaceAll(".", "/");
  return `/${page}`;
}

/**
A path fits when it is the file's, or the file's with its section filled in.
*/
function pathProblems(screen: Screen): readonly string[] {
  return screen.routes
    .filter(({ file, path: url }) => {
      const expected = pathOf(file);
      if (!expected?.endsWith("/$section")) return url !== expected;
      const base = expected.slice(0, -"$section".length);
      return (
        !url?.startsWith(base) || !/^[a-z-]+$/u.test(url.slice(base.length))
      );
    })
    .map(
      ({ file, path: url }) => `${screen.id}: ${file} is not ${String(url)}`,
    );
}

function packageProblems(
  screen: Screen,
  { cuts, owners }: Packages,
): readonly string[] {
  if (screen.class === "web") return [];
  const [builder = ""] = screen.packages;
  return [
    ...screen.packages
      .filter((name) => !cuts.has(name))
      .map((name) => `${screen.id}: the plan has no package ${name}`),
    ...(owners.has(builder)
      ? []
      : [`${screen.id}: ${builder} owns no Swift module`]),
    ...(screen.cut === "friends" && cuts.get(builder) !== "friends"
      ? [`${screen.id}: ${builder} is not in the friends cut`]
      : []),
  ];
}

function isDeclared(type: string, files: readonly SourceFile[]): boolean {
  const declaration = new RegExp(
    String.raw`\b(?:struct|class|enum|actor)\s+${type}\b`,
    "u",
  );
  return files.some((file) => declaration.test(codeOnly(file.text)));
}

function shippedProblems(
  screen: Screen,
  files: readonly SourceFile[],
): readonly string[] {
  if (screen.class === "web" || screen.status === "open") return [];
  return isDeclared(screen.swiftType, files)
    ? []
    : [`${screen.id}: no Swift type ${screen.swiftType} under ${IOS}/`];
}

/**
The pages `WebPage` names, by their path.
*/
function webPagesIn(text: string): readonly string[] {
  return text
    .split("\n")
    .map((line) => /^case \w+ = "(\/[^"]*)"$/u.exec(line.trim())?.[1])
    .filter((page) => page !== undefined);
}

function urlsOf(screens: readonly Screen[]): readonly string[] {
  return screens
    .flatMap((screen) => screen.routes.map((route) => route.path))
    .filter((url) => url !== undefined);
}

/**
Every page the app opens exists, and each `ios-v1` screen's page is one, or is linked to by one.
*/
function webPageProblems(
  { screens }: Ledger,
  opened: readonly string[],
  reachedFrom: Readonly<Record<string, string>>,
): readonly string[] {
  const known = new Set(urlsOf(screens));
  const later = new Set(
    urlsOf(
      screens.filter(
        (screen) => screen.class === "native" && screen.cut === "ios-v1",
      ),
    ),
  );
  return [
    ...opened
      .filter((url) => !known.has(url))
      .map((url) => `the app opens ${url}, which is no screen's`),
    ...[...later]
      .filter(
        (url) => !opened.includes(url) && !Object.hasOwn(reachedFrom, url),
      )
      .map((url) => `the app has no way to ${url}`),
    ...Object.entries(reachedFrom)
      .filter(([url]) => !later.has(url) || opened.includes(url))
      .map(([url]) => `${url} needs no page to be reached from`),
    ...Object.entries(reachedFrom)
      .filter(([, from]) => from !== SHARED_LINK && !opened.includes(from))
      .map(([url, from]) => `${url}: the app does not open ${from}`),
  ];
}

function cellsOf(line: string): readonly string[] {
  return line
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

/**
Each table row in a section of the plan, its cells by their column's name.
*/
function rowsUnder(heading: string): readonly ReadonlyMap<string, string>[] {
  const [, after = ""] = plan.split(`\n${heading}\n`);
  const level = heading.slice(0, heading.indexOf(" ") + 1);
  const [section = ""] = after.split(`\n${level}`);
  let columns: readonly string[] = [];
  const rows: ReadonlyMap<string, string>[] = [];
  let previous = "";
  for (const line of section.split("\n")) {
    if (line.startsWith("| -")) {
      columns = cellsOf(previous);
      rows.pop();
    } else if (line.startsWith("| ")) {
      const cells = cellsOf(line);
      rows.push(new Map(columns.map((name, at) => [name, cells[at] ?? ""])));
    }
    previous = line;
  }
  return rows;
}

function packagesIn(text: string): readonly string[] {
  return Array.from(text.matchAll(/FEAT-\d+[a-c]?/gu), ([name]) => name);
}

const packages: Packages = {
  cuts: new Map(
    rowsUnder("## Status").map((row) => [
      row.get("id") ?? "",
      row.get("cut") ?? "",
    ]),
  ),
  owners: new Set(
    rowsUnder("### Module ownership").flatMap((row) =>
      packagesIn(row.get("Package") ?? ""),
    ),
  ),
};

const ledger = ledgerSchema.parse(
  JSON.parse(readFileSync(`${IOS}/parity/screens.json`, "utf8")),
);
const routeFiles = walk(ROUTES)
  .filter((entry) => !entry.directory)
  .map((entry) => path.relative(ROUTES, entry.path));

const planted: Screen = {
  id: "planted",
  screen: "A planted screen",
  routes: [{ file: "planted/index.tsx", path: "/planted" }],
  class: "native",
  packages: ["FEAT-03a"],
  cut: "friends",
  status: "open",
};

describe("the rules themselves", () => {
  it("refuses a route with no row, and a row with no route", () => {
    const rows = { screens: [planted], excluded: [] };
    expect(routeProblems(rows, ["planted/index.tsx"])).toStrictEqual([]);
    expect(
      routeProblems(rows, ["planted/index.tsx", "fake.tsx"]),
    ).toStrictEqual(["fake.tsx has no place in the ledger"]);
    expect(routeProblems(rows, [])).toStrictEqual([
      "planted/index.tsx is in the ledger and does not exist",
    ]);
  });

  it("leaves out a file or a folder, and only what exists and is no screen's", () => {
    const rows = {
      screens: [planted],
      excluded: [
        { files: "desk/", reason: "the Desk" },
        { files: "out.ts", reason: "a link-out" },
      ],
    };
    const files = ["planted/index.tsx", "desk/index.tsx", "out.ts"];
    expect(routeProblems(rows, files)).toStrictEqual([]);
    expect(routeProblems(rows, files.slice(0, 1))).toStrictEqual([
      "desk/ is left out and does not exist",
      "out.ts is left out and does not exist",
    ]);
    const both = { files: "planted/", reason: "no reason" };
    expect(
      routeProblems(
        { screens: [planted], excluded: [both] },
        files.slice(0, 1),
      ),
    ).toStrictEqual(["planted/index.tsx is a screen's and also left out"]);
  });

  it.each([
    ["index.tsx", "/", true],
    ["closet/$itemId.tsx", "/closet/$itemId", true],
    ["closet/drafts.index.tsx", "/closet/drafts", true],
    ["account/$section.tsx", "/account/email", true],
    ["account/$section.tsx", "/account/$section", false],
    ["account/$section.tsx", "/settings/email", false],
    ["account/$section.tsx", undefined, false],
    ["closet/new.tsx", "/closet", false],
    ["__root.tsx", undefined, true],
    ["__root.tsx", "/", false],
  ])("reads %s at %s as %s", (file, url, fits) => {
    const screen = { ...planted, routes: [{ file, path: url }] };
    expect(pathProblems(screen)).toHaveLength(fits ? 0 : 1);
  });

  it("holds a native screen to a package that owns a module, in its cut", () => {
    expect(packageProblems(planted, packages)).toStrictEqual([]);
    expect(
      packageProblems({ ...planted, packages: ["FEAT-03b"] }, packages),
    ).toStrictEqual(["planted: FEAT-03b is not in the friends cut"]);
    expect(
      packageProblems(
        { ...planted, cut: "ios-v1", packages: ["FEAT-11", "FEAT-99"] },
        packages,
      ),
    ).toStrictEqual([
      "planted: the plan has no package FEAT-99",
      "planted: FEAT-11 owns no Swift module",
    ]);
  });

  it("holds a shipped screen to a Swift type that exists", () => {
    const shipped: Screen = {
      ...planted,
      status: "shipped",
      swiftType: "PlantedView",
    };
    expect(
      shippedProblems(shipped, [swift("public struct PlantedView: View {}")]),
    ).toStrictEqual([]);
    for (const text of [
      "struct PlantedViewModel {}",
      "// struct PlantedView",
      "let view = PlantedView()",
    ]) {
      expect(shippedProblems(shipped, [swift(text)])).toStrictEqual([
        "planted: no Swift type PlantedView under ios/",
      ]);
    }
  });

  it("holds the app to a way to each page it has no screen for", () => {
    const later: Screen = { ...planted, cut: "ios-v1" };
    const rows = { screens: [later], excluded: [] };
    expect(webPageProblems(rows, ["/planted"], {})).toStrictEqual([]);
    expect(webPageProblems(rows, [], {})).toStrictEqual([
      "the app has no way to /planted",
    ]);
    expect(webPageProblems(rows, ["/planted", "/gone"], {})).toStrictEqual([
      "the app opens /gone, which is no screen's",
    ]);
    const home: Screen = {
      ...planted,
      routes: [{ file: "index.tsx", path: "/" }],
    };
    const both = { screens: [later, home], excluded: [] };
    expect(webPageProblems(both, ["/"], { "/planted": "/" })).toStrictEqual([]);
    expect(
      webPageProblems(both, [], { "/planted": SHARED_LINK }),
    ).toStrictEqual([]);
    expect(webPageProblems(both, [], { "/planted": "/" })).toStrictEqual([
      "/planted: the app does not open /",
    ]);
    expect(
      webPageProblems(both, ["/", "/planted"], { "/planted": "/" }),
    ).toStrictEqual(["/planted needs no page to be reached from"]);
  });

  it("gives a web row no package, and a shipped row its type", () => {
    const web = {
      id: "terms",
      screen: "Terms",
      routes: [],
      class: "web",
      reason: "fixed words",
      cut: "web",
    };
    expect(screenSchema.safeParse(web).success).toBe(true);
    expect(
      screenSchema.safeParse({ ...web, packages: ["FEAT-03a"] }).success,
    ).toBe(false);
    expect(
      screenSchema.safeParse({ ...planted, status: "shipped" }).success,
    ).toBe(false);
  });
});

describe("ios/parity/screens.json", () => {
  it("reads the plan's packages and the routes", () => {
    expect(packages.cuts.get("FEAT-01")).toBe("friends");
    expect(packages.owners).toContain("FEAT-09b");
    expect(routeFiles).toContain("closet/index.tsx");
  });

  it("names each screen once", () => {
    const ids = ledger.screens.map((screen) => screen.id);
    expect(ids).toStrictEqual([...new Set(ids)]);
  });

  it("gives every route file one place", () => {
    expect(routeProblems(ledger, routeFiles)).toStrictEqual([]);
  });

  it("gives each route its URL", () => {
    expect(
      ledger.screens.flatMap((screen) => pathProblems(screen)),
    ).toStrictEqual([]);
  });

  it("has a way in the app to every page it has no screen for", () => {
    const file = swiftFiles(IOS).find(({ path: at }) =>
      at.endsWith("/WebPage.swift"),
    );
    const opened = webPagesIn(file?.text ?? "");
    expect(opened).toContain("/onboarding/settings");
    expect(webPageProblems(ledger, opened, REACHED_FROM)).toStrictEqual([]);
  });

  it("has each native screen built by a package that can build it", () => {
    expect(
      ledger.screens.flatMap((screen) => packageProblems(screen, packages)),
    ).toStrictEqual([]);
  });

  it("puts D-251's and D-279's screens in the friends build, and no others", () => {
    expect(
      ledger.screens
        .filter((screen) => screen.cut === "friends")
        .map((screen) => screen.id),
    ).toStrictEqual(FRIENDS_SCREENS);
  });

  it("names a Swift type for each shipped screen", () => {
    const files = swiftFiles(IOS);
    expect(files.length).toBeGreaterThan(0);
    expect(
      ledger.screens.flatMap((screen) => shippedProblems(screen, files)),
    ).toStrictEqual([]);
  });

  it("says what the plan's tables say", () => {
    const planned = rowsUnder("## Screens").map((row) => ({
      id: row.get("Id")?.replaceAll("`", ""),
      screen: row.get("Screen"),
      packages: packagesIn(row.get("Package") ?? ""),
      cut: row.get("Cut"),
    }));
    expect(
      ledger.screens.map((screen) => ({
        id: screen.id,
        screen: screen.screen,
        packages: screen.class === "web" ? [] : screen.packages,
        cut: screen.cut,
      })),
    ).toStrictEqual(planned);
  });
});
