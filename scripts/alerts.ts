/**
 * `npm run alerts -- [list|draft|sla] [--dry-run]` (design 317,
 * docs/dependencies.md §Alerts): the open Dependabot, code-scanning and
 * secret-scanning alerts of the repositories below, classified, against
 * the private drafts in the dialed.run Project.
 *
 *   list    print the table (the default); writes nothing
 *   draft   also draft every untriaged alert (the coordinator, at wave start)
 *   sla     draft urgent untriaged alerts, and any a week old, and mark
 *           drafts past their window, exiting 1 when it wrote anything
 *           (the daily run)
 *
 * "Fix now" is a leaked secret, a CVE in CISA's Known Exploited
 * Vulnerabilities list, or one with an EPSS of FIX_NOW_EPSS or more.
 *
 * ALERTS_EXTRA_REPOS names more repositories, as `owner/name` with a space
 * or a comma between.
 *
 * It uses the caller's own `gh` login (scopes `repo` and `project`) and
 * holds no secrets; a leaked secret's value is never asked for, and a link
 * to its page is never printed. Its output names open alerts: stdout and
 * the private Project only, never a file in the repo, an issue or a PR.
 */
import { execFile } from "node:child_process";
import process from "node:process";
import { promisify } from "node:util";

import {
  DRAFTS_QUERY,
  MODES,
  formatReport,
  listName,
  listPath,
  parseCodeScanningAlerts,
  parseDependabotAlerts,
  parseDraftsPage,
  parseKev,
  parseSecretAlerts,
  planRun,
  repoPath,
  reposToRead,
  triageCodeScanning,
  triageDependabot,
  triageSecret,
  whyMissing,
} from "./alerts/core";
import type {
  Draft,
  Kev,
  Missing,
  Mode,
  Repo,
  Tool,
  Triage,
} from "./alerts/core";
import { parseLockfile } from "./alerts/lockfile";
import {
  PROJECT_NUMBER,
  PROJECT_OWNER,
  PROJECT_QUERY,
  parseProject,
} from "./track/core";

const run = promisify(execFile);

/**
`gh api` fills this in from this checkout.
*/
const CHECKOUT_OWNER = "{owner}";

const REPOS: readonly Repo[] = [
  { owner: CHECKOUT_OWNER, name: "dialed.run" },
  { owner: CHECKOUT_OWNER, name: "dialed.run-site" },
  { owner: "ddteeter", name: "agentic-guardrails-scaffolding" },
];

async function gh(args: readonly string[]): Promise<string> {
  const { stdout } = await run("gh", [...args], {
    maxBuffer: 256 * 1024 * 1024,
    timeout: 120_000,
  });
  return stdout;
}

async function ghJson(args: readonly string[]): Promise<unknown> {
  const parsed: unknown = JSON.parse(await gh(args));
  return parsed;
}

function readList(repo: Repo, tool: Tool): Promise<unknown> {
  return ghJson(["api", "--paginate", "--slurp", listPath(repo, tool)]);
}

const KEV_URL =
  "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";

const KEV_MISSING: Missing = {
  kind: "unchecked",
  text: "KEV not checked: CISA's list did not load",
};

/**
 * CISA's whole list, matched here so that no CVE of ours is sent anywhere.
 * `undefined` when it cannot be read: the run goes on and says so.
 */
async function readKev(): Promise<Kev | undefined> {
  try {
    const response = await fetch(KEV_URL, {
      signal: AbortSignal.timeout(30_000),
    });
    return parseKev(await response.json());
  } catch (error) {
    console.error("the KEV list could not be read:", error);
    return undefined;
  }
}

/**
One list of a repository's alerts: read, or missing with the reason.
*/
type Answer =
  | { readonly name: string; readonly triages: readonly Triage[] }
  | { readonly missing: Missing };

/**
A list the repository does not have is said to be missing. Any other failure stops the run.
*/
async function answerOf(
  repo: Repo,
  tool: Tool,
  read: () => Promise<Triage[]>,
): Promise<Answer> {
  try {
    return { name: listName(repo.name, tool), triages: await read() };
  } catch (error) {
    const stderr =
      error instanceof Error && "stderr" in error ? String(error.stderr) : "";
    const missing = whyMissing(repo.name, tool, stderr);
    if (missing === undefined) throw error;
    return { missing };
  }
}

function answersOf(repo: Repo, kev: Kev | undefined): Promise<Answer[]> {
  return Promise.all([
    answerOf(repo, "dependabot", async () => {
      const [alerts, lock] = await Promise.all([
        readList(repo, "dependabot"),
        ghJson([
          "api",
          "-H",
          "Accept: application/vnd.github.raw+json",
          repoPath(repo, "contents/package-lock.json"),
        ]),
      ]);
      const lockfile = parseLockfile(lock);
      return parseDependabotAlerts(alerts).map((alert) =>
        triageDependabot(repo.name, alert, lockfile, kev),
      );
    }),
    answerOf(repo, "codeql", async () =>
      parseCodeScanningAlerts(await readList(repo, "codeql")).map((alert) =>
        triageCodeScanning(repo.name, alert),
      ),
    ),
    answerOf(repo, "secret", async () =>
      parseSecretAlerts(await readList(repo, "secret")).map((alert) =>
        triageSecret(repo.name, alert),
      ),
    ),
  ]);
}

async function readDrafts(): Promise<Draft[]> {
  const project = parseProject(
    await ghJson([
      "api",
      "graphql",
      "-f",
      `query=${PROJECT_QUERY}`,
      "-f",
      `owner=${PROJECT_OWNER}`,
      "-F",
      `number=${String(PROJECT_NUMBER)}`,
    ]),
  );
  const drafts: Draft[] = [];
  let after: string | undefined;
  do {
    const page = parseDraftsPage(
      await ghJson([
        "api",
        "graphql",
        "-f",
        `query=${DRAFTS_QUERY}`,
        "-f",
        `id=${project.id}`,
        ...(after === undefined ? [] : ["-f", `after=${after}`]),
      ]),
    );
    drafts.push(...page.drafts);
    after = page.next;
  } while (after !== undefined);
  return drafts;
}

function parseArgs(argv: readonly string[]): { mode: Mode; dryRun: boolean } {
  const words = argv.filter((arg) => arg !== "--dry-run");
  const [word = "list", ...rest] = words;
  const mode = MODES.find((known) => known === word);
  if (mode === undefined || rest.length > 0) {
    throw new Error("usage: npm run alerts -- [list|draft|sla] [--dry-run]");
  }
  return { mode, dryRun: argv.includes("--dry-run") };
}

async function main(): Promise<void> {
  const { mode, dryRun } = parseArgs(process.argv.slice(2));
  const repos = reposToRead(REPOS, process.env.ALERTS_EXTRA_REPOS);
  const kev = await readKev();
  const [drafts, ...perRepo] = await Promise.all([
    readDrafts(),
    ...repos.map((repo) => answersOf(repo, kev)),
  ]);
  const answers = perRepo.flat();
  const read = answers.filter((answer) => "name" in answer);
  const missing = answers.filter((answer) => "missing" in answer);
  const plan = planRun(
    read.flatMap((answer) => answer.triages),
    drafts,
    new Date(),
    mode,
    new Set(read.map((answer) => answer.name)),
  );
  console.log(
    formatReport(plan, [
      ...(kev === undefined ? [KEV_MISSING] : []),
      ...missing.map((answer) => answer.missing),
    ]),
  );
  const verb = dryRun ? "would" : "did";
  for (const draft of plan.create) {
    console.log(`${verb} draft: ${draft.title}`);
    if (dryRun) continue;
    await gh([
      "project",
      "item-create",
      String(PROJECT_NUMBER),
      "--owner",
      PROJECT_OWNER,
      "--title",
      draft.title,
      "--body",
      draft.body,
    ]);
  }
  for (const draft of plan.mark) {
    console.log(`${verb} mark: ${draft.title}`);
    if (dryRun) continue;
    await gh([
      "project",
      "item-edit",
      "--id",
      draft.id,
      "--title",
      draft.title,
      "--body",
      draft.body,
    ]);
  }
  const isWrote = plan.create.length + plan.mark.length > 0;
  if (mode === "sla" && isWrote) process.exitCode = 1;
}

await main();
