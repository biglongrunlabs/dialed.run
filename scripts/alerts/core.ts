/**
 * `npm run alerts`' logic (design 317), apart from `gh`: parsing the
 * alerts and the Project's drafts, classifying each alert, its window, and
 * what a run writes. Everything here takes data, so tests need no network.
 *
 * What it prints and writes names open alerts, so it goes only to stdout
 * and to private drafts in the Project, never to a file in the repo.
 */
import { satisfies } from "semver";
import { z } from "zod";

import { copiesOf, dependentsOf, doesAdmit } from "./lockfile";
import type { Lockfile } from "./lockfile";

const DAY_MS = 86_400_000;

/**
 * An untriaged alert gets its draft at this age, in days, from the daily
 * run. One whose window is URGENT_DAYS or less gets it the first time.
 */
export const DRAFT_AFTER_DAYS = 7;

/**
A "fix now" alert is resolved in this many days, from the day it became one.
*/
export const FIX_NOW_DAYS = 1;

/**
 * An alert is "fix now" when EPSS puts the chance that its CVE is exploited
 * in the next 30 days at this or more. The probability, not the percentile.
 */
export const FIX_NOW_EPSS = 0.2;

/**
A runtime or shipped alert rated high or critical is resolved in this many days.
*/
export const URGENT_DAYS = 14;

/**
Every other alert is resolved in this many days.
*/
export const STANDARD_DAYS = 30;

/**
A repository whose alerts are read.
*/
export interface Repo {
  readonly owner: string;
  readonly name: string;
}

const repoSchema = z
  .string()
  .regex(/^[\w.-]+\/[\w.-]+$/, "a repository is written owner/name")
  .transform((text): Repo => {
    const [owner = "", name = ""] = text.split("/", 2);
    return { owner, name };
  });

/**
 * The repositories a run reads: the ones named in the script, then those
 * in `extra`, written `owner/name` with a space or a comma between. A key
 * holds the name alone, so two repositories may not share one.
 */
export function reposToRead(
  named: readonly Repo[],
  extra = "",
): readonly Repo[] {
  const words = extra.split(/[\s,]+/).filter((word) => word !== "");
  const repos = [...named, ...words.map((word) => repoSchema.parse(word))];
  const names = new Set(repos.map((repo) => repo.name));
  if (names.size !== repos.length) {
    throw new Error("two repositories to read share a name");
  }
  return repos;
}

/**
The part of an alert's key that says what raised it.
*/
export type Tool = "dependabot" | "codeql" | "secret";

const LISTS: Readonly<Record<Tool, string>> = {
  dependabot: "dependabot/alerts?state=open&per_page=100",
  codeql: "code-scanning/alerts?state=open&per_page=100",
  // Without `hide_secret` the answer holds the leaked secret.
  secret: "secret-scanning/alerts?state=open&per_page=100&hide_secret=true",
};

/**
The `gh api` path of anything in a repository.
*/
export function repoPath(repo: Repo, rest: string): string {
  return `repos/${repo.owner}/${repo.name}/${rest}`;
}

/**
The `gh api` path of a repository's open alerts of one kind.
*/
export function listPath(repo: Repo, tool: Tool): string {
  return repoPath(repo, LISTS[tool]);
}

/**
 * A list of alerts that is not there: `off` is how the repository is set
 * up, and `unchecked` needs someone to look.
 */
export interface Missing {
  readonly kind: "off" | "unchecked";
  readonly text: string;
}

const NOT_ANSWERED: readonly (Missing & {
  readonly tool: Tool;
  readonly phrase: string;
})[] = [
  {
    tool: "codeql",
    phrase: "Code scanning is not enabled for this repository",
    kind: "off",
    text: "code scanning",
  },
  {
    tool: "codeql",
    phrase: "no analysis found",
    kind: "unchecked",
    text: "code scanning has never run",
  },
  {
    tool: "secret",
    phrase: "Secret scanning is disabled on this repository",
    kind: "off",
    text: "secret scanning",
  },
];

/**
 * Why a repository has no such list, from what `gh` printed as it failed.
 * `undefined` for any other failure, which is an error and stays one.
 */
export function whyMissing(
  repo: string,
  tool: Tool,
  stderr: string,
): Missing | undefined {
  const known = NOT_ANSWERED.find(
    (answer) => answer.tool === tool && stderr.includes(answer.phrase),
  );
  return known === undefined
    ? undefined
    : { kind: known.kind, text: `${repo}: ${known.text}` };
}

const packageSchema = z.object({ name: z.string() });
const scopeSchema = z.enum(["development", "runtime"]).nullable();
const patchedSchema = z.object({ identifier: z.string() }).nullable();
const alertNumberSchema = z.number().int();

const epssSchema = z.object({ percentage: z.number().min(0).max(1) });
const advisorySchema = z.object({
  severity: z.string(),
  summary: z.string(),
  cve_id: z.string().nullish(),
  epss: epssSchema.nullish(),
});

const dependabotAlertSchema = z.object({
  number: alertNumberSchema,
  html_url: z.string(),
  created_at: z.string(),
  dependency: z.object({ package: packageSchema, scope: scopeSchema }),
  security_advisory: advisorySchema,
  security_vulnerability: z.object({
    vulnerable_version_range: z.string(),
    first_patched_version: patchedSchema,
  }),
});

const locationSchema = z.object({
  path: z.string(),
  start_line: alertNumberSchema,
});
const nullableText = z.string().nullable();

const codeScanningAlertSchema = z.object({
  number: alertNumberSchema,
  html_url: z.string(),
  created_at: z.string(),
  rule: z.object({
    id: z.string(),
    severity: nullableText,
    security_severity_level: nullableText,
  }),
  most_recent_instance: z.object({ location: locationSchema }),
});

/**
 * What is read of a secret-scanning alert. The secret itself is not asked
 * for (`hide_secret`), and the alert's link is left out here because its
 * page shows the secret.
 */
const secretAlertSchema = z.object({
  number: alertNumberSchema,
  created_at: z.string(),
  secret_type: z.string(),
  secret_type_display_name: z.string().nullish(),
});

/**
`gh api --paginate --slurp` answers with an array of pages.
*/
function pagesOf<Item extends z.ZodType>(item: Item) {
  return z.array(z.array(item)).transform((pages) => pages.flat());
}

export type DependabotAlert = z.infer<typeof dependabotAlertSchema>;
export type CodeScanningAlert = z.infer<typeof codeScanningAlertSchema>;
export type SecretAlert = z.infer<typeof secretAlertSchema>;

export function parseDependabotAlerts(raw: unknown): DependabotAlert[] {
  return pagesOf(dependabotAlertSchema).parse(raw);
}

export function parseCodeScanningAlerts(raw: unknown): CodeScanningAlert[] {
  return pagesOf(codeScanningAlertSchema).parse(raw);
}

export function parseSecretAlerts(raw: unknown): SecretAlert[] {
  return pagesOf(secretAlertSchema).parse(raw);
}

const kevEntrySchema = z.object({ cveID: z.string() });
// An empty list would read as "nothing is exploited", so it is refused.
const kevSchema = z.object({ vulnerabilities: z.array(kevEntrySchema).min(1) });

/**
The CVEs in CISA's Known Exploited Vulnerabilities list.
*/
export type Kev = ReadonlySet<string>;

export function parseKev(raw: unknown): Kev {
  return new Set(kevSchema.parse(raw).vulnerabilities.map((v) => v.cveID));
}

/**
What is known of a CVE being exploited. `unknown`: the alert has no CVE to look up.
*/
export interface Exploited {
  readonly kev: "listed" | "not listed" | "unknown" | "not checked";
  /**
  EPSS's probability, from 0 to 1.
  */
  readonly epss: number | undefined;
}

function exploitedOf(
  advisory: DependabotAlert["security_advisory"],
  kev: Kev | undefined,
): Exploited {
  const { cve_id: cve, epss } = advisory;
  return { kev: kevOf(cve ?? undefined, kev), epss: epss?.percentage };
}

function kevOf(
  cve: string | undefined,
  kev: Kev | undefined,
): Exploited["kev"] {
  if (kev === undefined) return "not checked";
  if (cve === undefined) return "unknown";
  return kev.has(cve) ? "listed" : "not listed";
}

/**
"EPSS 1.50%, KEV not listed".
*/
export function exploitedText({ kev, epss }: Exploited): string {
  const score = epss === undefined ? "unknown" : `${(epss * 100).toFixed(2)}%`;
  return `EPSS ${score}, KEV ${kev}`;
}

/**
One open alert, classified.
*/
export interface Triage {
  /**
  `<repo>/<tool>/<number>`: the line a draft carries to name its alert.
  */
  readonly key: string;
  readonly tool: Tool;
  /**
  None for a leaked secret: the page it would open shows the secret.
  */
  readonly url: string | undefined;
  readonly openedAt: string;
  readonly severity: string;
  /**
  The package and its scope, or the rule.
  */
  readonly what: string;
  /**
  Why it is still open (Dependabot), where it is (CodeQL), or what to do (a secret).
  */
  readonly where: string;
  /**
  A runtime dependency, or code under `src/`.
  */
  readonly exposed: boolean;
  /**
  For a Dependabot alert only: the other tools name no CVE.
  */
  readonly exploited: Exploited | undefined;
  /**
  Alerts with one group share a draft: one package held by the same pins.
  */
  readonly group: string;
}

/**
GitHub writes ">= 7.0.0, < 7.30.1"; semver reads the same without commas.
*/
export function semverRange(githubRange: string): string {
  return githubRange.replaceAll(",", "");
}

/**
 * Why a Dependabot alert is still open, read from the lockfile: each
 * vulnerable copy's dependents either already take the patched version (a
 * refresh or the weekly PR fixes it) or pin below it.
 */
export function dependabotWhere(
  alert: DependabotAlert,
  lock: Lockfile,
): string {
  const name = alert.dependency.package.name;
  const range = semverRange(
    alert.security_vulnerability.vulnerable_version_range,
  );
  const copies = copiesOf(lock, name).filter((copy) => {
    const version = lock.packages[copy]?.version;
    return version !== undefined && satisfies(version, range);
  });
  if (copies.length === 0) return "not in the lockfile: closes on next scan";
  const patched = alert.security_vulnerability.first_patched_version;
  if (patched === null) return "no patched version yet";
  const blockers = new Set<string>();
  for (const copy of copies) {
    for (const dependent of dependentsOf(lock, copy)) {
      if (!doesAdmit(dependent.range, patched.identifier)) {
        blockers.add(
          `${dependent.name}@${dependent.version} wants ${dependent.range}`,
        );
      }
    }
  }
  return blockers.size === 0
    ? `awaiting-update: every dependent takes ${patched.identifier}`
    : `pinned: ${[...blockers].join("; ")} (fixed in ${patched.identifier})`;
}

/**
The "(fixed in …)" tail: alerts held by the same pins share a draft whatever their fix.
*/
const FIXED_IN = / \(fixed in [^)]*\)$/;

export function triageDependabot(
  repo: string,
  alert: DependabotAlert,
  lock: Lockfile,
  kev: Kev | undefined,
): Triage {
  const scope = alert.dependency.scope ?? "unknown scope";
  const name = alert.dependency.package.name;
  const where = dependabotWhere(alert, lock);
  return {
    key: `${repo}/dependabot/${String(alert.number)}`,
    tool: "dependabot",
    url: alert.html_url,
    openedAt: alert.created_at,
    severity: alert.security_advisory.severity,
    what: `${name} (${scope}): ${alert.security_advisory.summary}`,
    where,
    exposed: alert.dependency.scope === "runtime",
    exploited: exploitedOf(alert.security_advisory, kev),
    group: `${repo}/dependabot ${name} ${where.replace(FIXED_IN, "")}`,
  };
}

const ZONES: readonly (readonly [prefix: string, zone: string])[] = [
  ["src/", "shipped"],
  ["test/", "test"],
  ["e2e/", "test"],
  ["design/", "archive"],
  ["plan/", "archive"],
];

/**
Where a path sits: shipped code, tests, the read-only archives, or tooling.
*/
export function zoneOf(path: string): string {
  return ZONES.find(([prefix]) => path.startsWith(prefix))?.[1] ?? "tooling";
}

export function triageCodeScanning(
  repo: string,
  alert: CodeScanningAlert,
): Triage {
  const { path, start_line: line } = alert.most_recent_instance.location;
  const zone = zoneOf(path);
  const key = `${repo}/codeql/${String(alert.number)}`;
  return {
    key,
    tool: "codeql",
    group: key,
    url: alert.html_url,
    openedAt: alert.created_at,
    severity:
      alert.rule.security_severity_level ?? alert.rule.severity ?? "unrated",
    what: alert.rule.id,
    where: `${zone}: ${path}:${String(line)}`,
    exposed: zone === "shipped",
    exploited: undefined,
  };
}

export function triageSecret(repo: string, alert: SecretAlert): Triage {
  const key = `${repo}/secret/${String(alert.number)}`;
  return {
    key,
    tool: "secret",
    group: key,
    url: undefined,
    openedAt: alert.created_at,
    severity: "critical",
    what: `leaked secret: ${alert.secret_type_display_name ?? alert.secret_type}`,
    where: "revoke it first; the alert is in the repo's Security tab",
    exposed: true,
    exploited: undefined,
  };
}

const SEVERE: ReadonlySet<string> = new Set(["high", "critical"]);

/**
 * The top class, whatever the severity or scope: a leaked secret, a CVE
 * known to be exploited, or one likely to be soon.
 */
export function isFixNow({ tool, exploited }: Triage): boolean {
  return (
    tool === "secret" ||
    exploited?.kev === "listed" ||
    (exploited?.epss ?? 0) >= FIX_NOW_EPSS
  );
}

/**
The days an alert has to be resolved in.
*/
export function windowDays(triage: Triage): number {
  if (isFixNow(triage)) return FIX_NOW_DAYS;
  const isSevere = SEVERE.has(triage.severity);
  return isSevere && triage.exposed ? URGENT_DAYS : STANDARD_DAYS;
}

/**
Whole days from `openedAt` to `now`.
*/
export function ageDays(openedAt: string, now: Date): number {
  return Math.floor((now.getTime() - Date.parse(openedAt)) / DAY_MS);
}

const DRAFTS_PAGE_SIZE = 100;

export const DRAFTS_QUERY = `query($id: ID!, $after: String) {
  node(id: $id) {
    ... on ProjectV2 {
      items(first: ${String(DRAFTS_PAGE_SIZE)}, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          status: fieldValueByName(name: "Status") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
          content {
            __typename
            ... on DraftIssue { id title body }
          }
        }
      }
    }
  }
}`;

const pageInfoSchema = z.object({
  hasNextPage: z.boolean(),
  endCursor: z.string().nullable(),
});
const optionalText = z.string().optional();
const contentSchema = z
  .object({
    __typename: z.string(),
    id: optionalText,
    title: optionalText,
    body: optionalText,
  })
  .nullable();
const itemSchema = z.object({
  status: z.object({ name: optionalText }).nullable(),
  content: contentSchema,
});
const itemsSchema = z.object({
  pageInfo: pageInfoSchema,
  nodes: z.array(itemSchema),
});
const draftsResponseSchema = z.object({
  data: z.object({ node: z.object({ items: itemsSchema }) }),
});

/**
A draft in the Project that names one or more alerts.
*/
export interface Draft {
  /**
  The DraftIssue's id, which `gh project item-edit --id` takes.
  */
  readonly id: string;
  readonly keys: readonly string[];
  readonly title: string;
  readonly body: string;
  readonly done: boolean;
}

const KEY_LINES = /^alert-key: (\S+)$/gm;

export interface DraftsPage {
  readonly drafts: readonly Draft[];
  readonly next: string | undefined;
}

/**
One page of DRAFTS_QUERY: its drafts that carry an `alert-key` line.
*/
export function parseDraftsPage(raw: unknown): DraftsPage {
  const { pageInfo, nodes } = draftsResponseSchema.parse(raw).data.node.items;
  const drafts: Draft[] = [];
  for (const { status, content } of nodes) {
    if (content?.__typename !== "DraftIssue" || content.id === undefined) {
      continue;
    }
    const body = content.body ?? "";
    const keys = Array.from(
      body.matchAll(KEY_LINES),
      (match) => match[1] ?? "",
    );
    if (keys.length === 0) continue;
    drafts.push({
      id: content.id,
      keys,
      title: content.title ?? "",
      body,
      done: status?.name === "Done",
    });
  }
  const next = pageInfo.hasNextPage
    ? (pageInfo.endCursor ?? undefined)
    : undefined;
  return { drafts, next };
}

function isoDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/**
 * When an alert's window started: the day it opened, or for a "fix now" one
 * the day its draft first said so, which is today when none has.
 */
function startOf(triage: Triage, draft: Draft | undefined, now: Date): number {
  if (!isFixNow(triage)) return Date.parse(triage.openedAt);
  const since = FIX_NOW_LINE.exec(draft?.body ?? "")?.[1];
  return since === undefined ? now.getTime() : Date.parse(since);
}

const FIX_NOW_TITLE = "FIX NOW: ";
const FIX_NOW_LINE = /^fix-now: (\d{4}-\d{2}-\d{2})$/m;

function fixNowLine(now: Date): string {
  return `fix-now: ${isoDay(now.getTime())}`;
}

export interface DraftText {
  readonly title: string;
  readonly body: string;
}

/**
 * One draft for a group of alerts: a key line each, then each alert. The
 * alerts of a group are all "fix now" or none is.
 */
export function draftFor(
  group: readonly [Triage, ...Triage[]],
  now: Date,
): DraftText {
  const [first] = group;
  const isUrgent = isFixNow(first);
  const subject = first.what.split(":", 1)[0] ?? "";
  const more = group.length > 1 ? ` and ${String(group.length - 1)} more` : "";
  const due = Math.min(
    ...group.map(
      (triage) => startOf(triage, undefined, now) + windowDays(triage) * DAY_MS,
    ),
  );
  return {
    title: `${isUrgent ? FIX_NOW_TITLE : ""}Alert ${first.key}${more}: ${subject}`,
    body: [
      ...group.map((triage) => `alert-key: ${triage.key}`),
      ...(isUrgent ? [fixNowLine(now)] : []),
      "",
      `Resolve by ${isoDay(due)}.`,
      "",
      ...group.flatMap((triage) => [
        `- ${triage.severity}, opened ${isoDay(Date.parse(triage.openedAt))}: ${triage.what}`,
        `  ${triage.where}`,
        ...(triage.exploited === undefined
          ? []
          : [`  ${exploitedText(triage.exploited)}`]),
        ...(triage.url === undefined ? [] : [`  ${triage.url}`]),
      ]),
      "",
      "Disposition: the coordinator writes it here (fix in a lane, override, a dismissal for the owner, or wait for the update).",
    ].join("\n"),
  };
}

const PAST_LINE = /^past-window: /m;

export const MODES = ["list", "draft", "sla"] as const;

export type Mode = (typeof MODES)[number];

export type RowState = "untriaged" | "triaged" | "past window";

export interface Row {
  readonly triage: Triage;
  readonly age: number;
  readonly window: number;
  readonly fixNow: boolean;
  readonly state: RowState;
}

export interface Plan {
  readonly rows: readonly Row[];
  readonly create: readonly DraftText[];
  readonly mark: readonly (DraftText & { readonly id: string })[];
  /**
  Open drafts whose alerts were all looked for and are no longer open: the coordinator closes them.
  */
  readonly stale: readonly Draft[];
}

function stateOf(isPast: boolean, isDrafted: boolean): RowState {
  if (isPast) return "past window";
  return isDrafted ? "triaged" : "untriaged";
}

function rowOf(triage: Triage, draft: Draft | undefined, now: Date): Row {
  const window = windowDays(triage);
  const isPast = now.getTime() - startOf(triage, draft, now) >= window * DAY_MS;
  return {
    triage,
    age: ageDays(triage.openedAt, now),
    window,
    fixNow: isFixNow(triage),
    state: stateOf(isPast, draft !== undefined),
  };
}

/**
The untriaged alerts this run drafts, grouped by what holds them open.
*/
function draftsToCreate(
  rows: readonly Row[],
  mode: Mode,
  now: Date,
): DraftText[] {
  const groups = new Map<string, [Triage, ...Triage[]]>();
  for (const { triage, age, window, fixNow } of rows) {
    const isDue =
      mode === "draft" ||
      (mode === "sla" && (window <= URGENT_DAYS || age >= DRAFT_AFTER_DAYS));
    if (!isDue) continue;
    const name = `${fixNow ? FIX_NOW_TITLE : ""}${triage.group}`;
    const group = groups.get(name);
    if (group === undefined) groups.set(name, [triage]);
    else group.push(triage);
  }
  return Array.from(groups.values(), (group) => draftFor(group, now));
}

/**
A draft with the marks its alerts now call for, or `undefined` when it has them.
*/
function markedDraft(
  draft: Draft,
  rows: readonly Row[],
  now: Date,
): (DraftText & { id: string }) | undefined {
  const isNewlyUrgent =
    rows.some((row) => row.fixNow) && !FIX_NOW_LINE.test(draft.body);
  const isNewlyPast =
    rows.some((row) => row.state === "past window") &&
    !PAST_LINE.test(draft.body);
  if (!isNewlyUrgent && !isNewlyPast) return undefined;
  const marks = [
    ...(isNewlyUrgent ? [fixNowLine(now)] : []),
    ...(isNewlyPast ? [`past-window: ${isoDay(now.getTime())}`] : []),
  ];
  return {
    id: draft.id,
    title: `${isNewlyUrgent ? FIX_NOW_TITLE : ""}${draft.title}`,
    body: `${draft.body}\n\n${marks.join("\n")}`,
  };
}

/**
Every draft that needs a mark, each once however many of its alerts call for it.
*/
function draftsToMark(
  rows: readonly Row[],
  byKey: ReadonlyMap<string, Draft>,
  now: Date,
): (DraftText & { id: string })[] {
  const byDraft = new Map<Draft, Row[]>();
  for (const row of rows) {
    const draft = byKey.get(row.triage.key);
    if (draft === undefined) continue;
    byDraft.set(draft, [...(byDraft.get(draft) ?? []), row]);
  }
  return Array.from(byDraft, ([draft, own]) =>
    markedDraft(draft, own, now),
  ).filter((marked) => marked !== undefined);
}

/**
`<repo>/<tool>`: one list of alerts, and the start of each of its keys.
*/
export function listName(repo: string, tool: Tool): string {
  return `${repo}/${tool}`;
}

/**
 * What a run writes. `draft` drafts every untriaged alert (wave start);
 * `sla` drafts the urgent ones and those open DRAFT_AFTER_DAYS, and marks a
 * draft, once each, when an alert of it becomes "fix now" and when one
 * passes its window (the daily run); `list` writes nothing.
 *
 * `read` holds the `listName` of every list that answered. An alert from
 * any other list is unknown, not closed, so its draft is never called stale.
 */
export function planRun(
  triages: readonly Triage[],
  drafts: readonly Draft[],
  now: Date,
  mode: Mode,
  read: ReadonlySet<string>,
): Plan {
  const byKey = new Map<string, Draft>();
  for (const draft of drafts) {
    for (const key of draft.keys) byKey.set(key, draft);
  }
  const rows = triages.map((triage) =>
    rowOf(triage, byKey.get(triage.key), now),
  );
  const untriaged = rows.filter((row) => !byKey.has(row.triage.key));
  const open = new Set(triages.map((triage) => triage.key));
  const stale = drafts.filter(
    (draft) =>
      !draft.done &&
      draft.keys.every(
        (key) => !open.has(key) && read.has(key.slice(0, key.lastIndexOf("/"))),
      ),
  );
  return {
    rows,
    create: draftsToCreate(untriaged, mode, now),
    mark: mode === "sla" ? draftsToMark(rows, byKey, now) : [],
    stale,
  };
}

function rowLines({ triage, age, window, state, fixNow }: Row): string[] {
  const { key, severity, what, where, exploited } = triage;
  const note = fixNow ? `${state}  ` : "";
  return [
    `  ${key}  ${severity}  ${String(age)}/${String(window)}d  ${note}${what}`,
    `      ${where}`,
    ...(exploited === undefined ? [] : [`      ${exploitedText(exploited)}`]),
  ];
}

/**
The daily run's notification looks for the first of these headings.
*/
const MISSING_HEADINGS: readonly (readonly [Missing["kind"], string])[] = [
  ["unchecked", "COULD NOT BE CHECKED"],
  ["off", "off for this repo"],
];

/**
 * The table `npm run alerts` prints: "fix now" first, then worst state
 * first, then what it could not check.
 */
export function formatReport(plan: Plan, missing: readonly Missing[]): string {
  const states: readonly RowState[] = ["past window", "untriaged", "triaged"];
  const sections = [
    { name: "FIX NOW", rows: plan.rows.filter((row) => row.fixNow) },
    ...states.map((state) => ({
      name: state,
      rows: plan.rows.filter((row) => !row.fixNow && row.state === state),
    })),
  ];
  const lines: string[] = [];
  for (const { name, rows } of sections) {
    if (rows.length === 0) continue;
    lines.push(
      `${name} (${String(rows.length)})`,
      ...rows.flatMap((row) => rowLines(row)),
    );
  }
  if (plan.stale.length > 0) {
    lines.push(`drafts whose alerts closed (${String(plan.stale.length)})`);
    for (const draft of plan.stale) lines.push(`  ${draft.title}`);
  }
  if (lines.length === 0) lines.push("no open alerts");
  for (const [kind, heading] of MISSING_HEADINGS) {
    const own = missing.filter((list) => list.kind === kind);
    if (own.length === 0) continue;
    lines.push(`${heading} (${String(own.length)})`);
    for (const { text } of own) lines.push(`  ${text}`);
  }
  return lines.join("\n");
}
