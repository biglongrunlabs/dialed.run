import ts from "typescript";
import { describe, expect, it } from "vitest";

import { pickNodes } from "../../scripts/diagrams/syntax";
import { EMAIL_LINK_LANDINGS } from "../../src/modules/account/route-decisions";
import { heldBy } from "./routes";
import { lastNameOf, SourceTree, treeOf, unwrapped } from "./source-tree";

/**
 * **Every link the app builds on its own origin is on the email-link
 * landings, or exempt with a reason** (#1335, after #1287).
 *
 * The handle and terms gates redirect a signed-in runner from any page
 * not on their open lists, and drop a link's token on the way. The links
 * we email are built as `${origin}/<path>` in `email/content.ts`, the
 * `*Url()` helpers, `deletion-link.ts`, `access.ts` and the reset mail;
 * this reads all of `src/` for a path put on an origin rather than that
 * list of files, so a builder in a new file is held to it too, whether it
 * is a template, a `+` or a `new URL(path, origin)`. A path is read up to
 * its query or its first `${…}`, so `/kit/${id}` is `/kit/`.
 *
 * An origin is anything whose name ends in one (`mail.origin`,
 * `PUBLIC_ORIGIN`, `origin()`), whatever it holds, and a name that holds
 * one.
 */

/**
 * The paths built on the origin that stay behind the gates, or that no
 * gate sees, each with why.
 */
const EXEMPT: Readonly<Record<string, string>> = {
  "/auth/login":
    "the auth pages are open past every gate, by their `/auth/` prefix",
  "/kit/":
    "the open web: the root never asks who is looking there (`isOpenWebPath`)",
  "/@": "the open web, as `/kit/`: a profile's report location, not emailed",
  "/": "a public photo's URL (`lib/public-photos`), a file the router never sees",
  "/og/default":
    "the open web's share picture, which the Worker answers; no page, not emailed",
  "/account/export/":
    "a download its own server handler answers; no page gate sees the request",
  "/runs/strava-callback": "Strava's OAuth return, not an emailed link",
  "/join":
    "behind both gates on purpose, and no ruling needed: the gates act only on a signed-in runner, and one sent on to sign-up goes to the feed (#1386), where the gates meet them anyway; gated is the same end, one hop shorter",
  "/runs/strava":
    "an app page the runner opens to do something in the app; the gates come first there as on any page",
  "/runs/new": "an app page, as `/runs/strava`",
  "/desk": "an app page, as `/runs/strava` (the Desk's own)",
  "/desk/review": "an app page, as `/desk`",
  "/account/notifications":
    "Email settings: an app page, as `/runs/strava`; the one-press way out of an email is the unsubscribe link, which is a landing",
};

/**
 * The sites that build on the origin from a value rather than a literal
 * path, by file, with what each builds. A new one fails until it is read
 * and listed.
 */
const DYNAMIC: Readonly<Record<string, number>> = {
  // COMMUNITY_RULES_PATH: `/terms#the-rules`, a landing.
  "src/modules/email/content.ts": 1,
  // Garmin's API on its own origin, not ours.
  "src/modules/runs/garmin/api.ts": 1,
  // The breached-password range and Strava's two OAuth calls, on theirs.
  "src/modules/auth/breached-password.ts": 1,
  "src/modules/runs/strava/api.ts": 2,
  // The OG card's own request, and the card's URL: the open web.
  "src/modules/ops/public-web/og/render.ts": 1,
  "src/modules/feed/public-web/public-kit-shape.ts": 1,
  // The `/join` link the Desk copies for a code, whose path the router
  // writes; `/join` is exempt above.
  "src/modules/account/access/components/DeskCodes.tsx": 1,
  // Another site's address, without its query.
  "src/modules/enrichment/model/chat-completions.ts": 1,
  "src/modules/enrichment/snapshot.ts": 1,
  // Judges a path it is given, and builds no link.
  "src/lib/return-path.ts": 1,
  // Strava's OAuth return to settings, not emailed.
  "src/modules/runs/strava/oauth.ts": 1,
};

/**
Another site's origin, by its name: nothing built on it is a page of ours.
*/
const ELSEWHERE: ReadonlySet<string> = new Set([
  "API_ORIGIN",
  "TURNSTILE_ORIGIN",
  "marketingOrigin",
  "productionPhotosOrigin",
]);

/**
Whether a mutation run chose this branch for a mutant, not for the code.
*/
function isChoosingMutant(
  node: ts.Node | undefined,
): node is ts.ConditionalExpression {
  return (
    node !== undefined &&
    ts.isConditionalExpression(node) &&
    ts.isCallExpression(node.condition) &&
    lastNameOf(node.condition.expression)?.startsWith("stryMutAct_") === true
  );
}

function isJoinedBy(
  node: ts.Node,
  token: ts.SyntaxKind.CommaToken | ts.SyntaxKind.PlusToken,
): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === token;
}

/**
The code as it was written, behind the mutants a mutation run puts first:
`mutant() ? changed : (covered(), code)`.
*/
function asWritten(written: ts.Expression): ts.Expression {
  let value = unwrapped(written);
  for (;;) {
    if (isChoosingMutant(value)) value = unwrapped(value.whenFalse);
    else if (isJoinedBy(value, ts.SyntaxKind.CommaToken)) {
      value = unwrapped(value.right);
    } else return value;
  }
}

/**
Whether a node is in a mutant, a changed copy of code read beside it.
*/
function isInMutant(node: ts.Node): boolean {
  return (
    ts.findAncestor(
      node,
      (at) => isChoosingMutant(at.parent) && at.parent.whenTrue === at,
    ) !== undefined
  );
}

function isNamedOrigin(written: ts.Expression): boolean {
  const read = ts.isCallExpression(written) ? written.expression : written;
  const name = lastNameOf(read) ?? "";
  return /origin$/iu.test(name) && !ELSEWHERE.has(name);
}

function isOrigin(expression: ts.Expression): boolean {
  const written = asWritten(expression);
  return isNamedOrigin(written) || isNamedOrigin(asWritten(heldBy(written)));
}

/**
What follows an origin: text, or a value the code works out.
*/
type Piece = string | ts.Expression;

/**
The pieces a value is joined from, by a template or by `+`.
*/
function piecesOf(written: ts.Expression): Piece[] {
  const value = asWritten(written);
  if (ts.isStringLiteralLike(value)) return [value.text];
  if (ts.isTemplateExpression(value)) {
    return [
      value.head.text,
      ...value.templateSpans.flatMap(({ expression, literal }) => [
        expression,
        literal.text,
      ]),
    ];
  }
  return isJoinedBy(value, ts.SyntaxKind.PlusToken)
    ? [...piecesOf(value.left), ...piecesOf(value.right)]
    : [value];
}

/**
Whether a value is one part of a longer one, which is read whole.
*/
function isPart(value: ts.Expression): boolean {
  const { parent } = value;
  const isWhole =
    ts.isParenthesizedExpression(parent) ||
    isChoosingMutant(parent) ||
    isJoinedBy(parent, ts.SyntaxKind.CommaToken);
  return isWhole ? isPart(parent) : isJoinedBy(parent, ts.SyntaxKind.PlusToken);
}

/**
 * Each path a value puts on an origin; undefined for one the code works
 * out.
 */
function pathsOn(value: ts.Expression): (string | undefined)[] {
  const pieces = piecesOf(value).filter((piece) => piece !== "");
  return pieces
    .flatMap((piece, at) =>
      typeof piece !== "string" && isOrigin(piece)
        ? pieces.slice(at + 1, at + 2)
        : [],
    )
    .filter((next) => typeof next !== "string" || next.startsWith("/"))
    .map((next) =>
      typeof next === "string" ? /^[^?#$\s"'`]*/u.exec(next)?.[0] : undefined,
    );
}

/**
The path a `new URL(path, origin)` gives; undefined when it is worked out.
*/
function pathGiven(path: ts.Expression): string | undefined {
  const first = piecesOf(path).find((piece) => piece !== "");
  return typeof first === "string" ? /^[^?#]*/u.exec(first)?.[0] : undefined;
}

interface Built {
  readonly at: string;
  /**
  Undefined for a path the code works out.
  */
  readonly path: string | undefined;
}

function builtIn(tree: SourceTree): Built[] {
  const files = new Set([...tree.naming("rigin"), ...tree.naming("ORIGIN")]);
  return [...files].flatMap((file) =>
    pickNodes(file, (node): (string | undefined)[] | undefined => {
      const isJoined =
        ts.isTemplateExpression(node) ||
        isJoinedBy(node, ts.SyntaxKind.PlusToken);
      if (isInMutant(node)) return undefined;
      if (isJoined) return isPart(node) ? undefined : pathsOn(node);
      if (!ts.isNewExpression(node) || lastNameOf(node.expression) !== "URL") {
        return undefined;
      }
      const [path, base] = node.arguments ?? [];
      return path !== undefined && base !== undefined && isOrigin(base)
        ? [pathGiven(path)]
        : undefined;
    })
      .flat()
      .map((path) => ({ at: file.fileName, path })),
  );
}

// A rewritten file still holds every path it was written with.
const BUILT = builtIn(treeOf("src/**/*.{ts,tsx}", () => true));

const built = new Map<string, Set<string>>();
const dynamic = new Map<string, number>();
for (const { at, path } of BUILT) {
  if (path === undefined) dynamic.set(at, (dynamic.get(at) ?? 0) + 1);
  else built.set(path, new Set([...(built.get(path) ?? []), at]));
}

describe("emailed links and the gates (#1335)", () => {
  it("found the builders it is meant to read", () => {
    // An empty scan would pass everything below.
    expect(built.get("/account/verify")).toContain(
      "src/modules/account/verification/verification.ts",
    );
    expect(built.get("/account/deletion")).toContain(
      "src/modules/account/data/deletion-link.ts",
    );
  });

  it("holds every path built on the origin to the landings or an exemption", () => {
    const landings = new Set(EMAIL_LINK_LANDINGS);
    const unplaced = [...built]
      .map(([path]) => path)
      .filter((path) => !landings.has(path) && !Object.hasOwn(EXEMPT, path))
      .map((path) => `${path} (${[...(built.get(path) ?? [])].join(", ")})`);
    expect(unplaced).toStrictEqual([]);
  });

  it("names no landing or exemption that nothing builds", () => {
    const stale = [...EMAIL_LINK_LANDINGS, ...Object.keys(EXEMPT)].filter(
      (path) => !built.has(path),
    );
    expect(stale).toStrictEqual([]);
  });

  it("exempts no landing", () => {
    expect(
      EMAIL_LINK_LANDINGS.filter((path) => Object.hasOwn(EXEMPT, path)),
    ).toStrictEqual([]);
  });

  it("knows every site that builds on the origin from a value", () => {
    expect(Object.fromEntries(dynamic)).toStrictEqual(DYNAMIC);
  });
});

function pathsBuiltBy(code: string): (string | undefined)[] {
  return builtIn(new SourceTree({ "src/a.ts": code })).map(({ path }) => path);
}

/**
What a mutation run writes for `code`: a mutant of it, or the code itself.
*/
function mutated(code: string, mutant: string): string {
  return `(stryMutAct_9fa48("0") ? ${mutant} : (stryCov_9fa48("0"), ${code}))`;
}

describe("a file a mutation run has rewritten", () => {
  it.each([
    [`new URL(${mutated("`/kit/${id}`", "``")}, origin).href`, ["/kit/"]],
    [mutated("`${origin}/a`", "``"), ["/a"]],
    [mutated('origin + "/a"', 'origin - "/a"'), ["/a"]],
    [`origin + ${mutated('"/a"', '""')}`, ["/a"]],
    [`${mutated('origin + "/a"', 'origin - "/a"')} + token`, ["/a"]],
    ["`${" + mutated("mail?.origin", "mail.origin") + "}/a`", ["/a"]],
    [
      mutated("isOn && `${origin}${path}`", "isOn || `${origin}${path}`"),
      [undefined],
    ],
    [
      `stryMutAct_9fa48("1") ? false : ${mutated("isOn && `${origin}/a`", "true")}`,
      ["/a"],
    ],
  ])("reads %s as it was written", (code, paths) => {
    expect(pathsBuiltBy(code)).toStrictEqual(paths);
  });

  it("still says a path the code itself chooses is worked out", () => {
    expect(pathsBuiltBy('new URL(isOn ? "/a" : "/b", origin)')).toStrictEqual([
      undefined,
    ]);
  });
});

describe("the reader of paths on an origin", () => {
  it.each([
    ["`${origin}/a/b?token=${token}`", "/a/b"],
    ["`${mail.origin}/a#top`", "/a"],
    ["`see ${origin}/kit/${id}/x`", "/kit/"],
    ['`${mail["origin"]}/a`', "/a"],
    ["`${origin()}/a`", "/a"],
    ["`${PUBLIC_ORIGIN}/a`", "/a"],
    ["`${appOrigin}/a`", "/a"],
    ['origin + "/a?b=" + token', "/a"],
    ["origin + `/a/${id}`", "/a/"],
    ['new URL("/a?b", origin)', "/a"],
    ["new URL(`/kit/${id}`, page.origin).href", "/kit/"],
    ["function f() { const base = deps.origin; return `${base}/a`; }", "/a"],
    ["const { origin } = deps; `${origin}/a`", "/a"],
    ["const origin = appUrl(); `${origin}/a`", "/a"],
    ["const origin = env.BASE_URL; `${origin}/a`", "/a"],
    ["let origin = pick(); `${origin}/a`", "/a"],
  ])("reads %s", (code, path) => {
    expect(pathsBuiltBy(code)).toStrictEqual([path]);
  });

  it.each([
    "`${origin}${path}`",
    "origin + path",
    "new URL(path, origin)",
    "new URL(`${path}?a`, origin)",
  ])("says %s is worked out", (code) => {
    expect(pathsBuiltBy(code)).toStrictEqual([undefined]);
  });

  it.each([
    "// `${origin}/a`",
    "`${origin} and more`",
    "`${path}${origin}`",
    "`${marketingOrigin()}/invite`",
    'new URL("/a", request.url)',
    "new URL(origin)",
    "`${original}/a`",
  ])("leaves %s", (code) => {
    expect(pathsBuiltBy(code)).toStrictEqual([]);
  });
});
