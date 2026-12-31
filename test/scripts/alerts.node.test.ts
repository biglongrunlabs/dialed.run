import { validRange } from "semver";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  ageDays,
  dependabotWhere,
  draftFor,
  formatReport,
  listPath,
  parseCodeScanningAlerts,
  parseDependabotAlerts,
  parseDraftsPage,
  parseKev,
  parseSecretAlerts,
  planRun,
  reposToRead,
  semverRange,
  triageCodeScanning,
  triageDependabot,
  triageSecret,
  whyMissing,
  windowDays,
  zoneOf,
} from "../../scripts/alerts/core";
import type {
  CodeScanningAlert,
  DependabotAlert,
  Draft,
  Exploited,
  Kev,
  Mode,
  Triage,
} from "../../scripts/alerts/core";
import {
  copiesOf,
  dependentsOf,
  doesAdmit,
  nameAt,
  parseLockfile,
  resolveFrom,
} from "../../scripts/alerts/lockfile";

// GitHub answers with JSON null; this is one, made the way JSON makes it.
const NOTHING = z.null().parse(JSON.parse("null"));

// Every package, rule, path and number below is invented (design 317): a
// fixture copied from a real open alert would publish it.

const lock = parseLockfile({
  packages: {
    "": { dependencies: { "app-lib": "^2.0.0", "loose-dep": "^1.0.0" } },
    "node_modules/app-lib": {
      version: "2.1.0",
      dependencies: { "tiny-net": "1.4.0" },
    },
    "node_modules/loose-dep": {
      version: "1.2.0",
      dependencies: { "tiny-net": "^1.4.0" },
    },
    "node_modules/tiny-net": { version: "1.4.0" },
    "node_modules/@scope/tool": {
      version: "3.0.0",
      optionalDependencies: { "tiny-net": "~1.3.0" },
    },
    "node_modules/@scope/tool/node_modules/tiny-net": { version: "1.3.2" },
    "node_modules/peer-user": {
      version: "0.1.0",
      peerDependencies: { "absent-peer": "*" },
    },
  },
});

describe("the lockfile reader", () => {
  it("names the package at an install path", () => {
    expect(nameAt("")).toBe("");
    expect(nameAt("node_modules/tiny-net")).toBe("tiny-net");
    expect(nameAt("node_modules/@scope/tool/node_modules/tiny-net")).toBe(
      "tiny-net",
    );
    expect(nameAt("node_modules/@scope/tool")).toBe("@scope/tool");
  });

  it("resolves a package's own nested copy before the hoisted one", () => {
    expect(resolveFrom(lock, "node_modules/@scope/tool", "tiny-net")).toBe(
      "node_modules/@scope/tool/node_modules/tiny-net",
    );
    expect(resolveFrom(lock, "node_modules/app-lib", "tiny-net")).toBe(
      "node_modules/tiny-net",
    );
    expect(resolveFrom(lock, "", "app-lib")).toBe("node_modules/app-lib");
    expect(
      resolveFrom(lock, "node_modules/peer-user", "absent-peer"),
    ).toBeUndefined();
  });

  it("walks out through each enclosing node_modules", () => {
    const deep = parseLockfile({
      packages: {
        "node_modules/a": { version: "1.0.0" },
        "node_modules/a/node_modules/b": { version: "1.0.0" },
        "node_modules/a/node_modules/b/node_modules/c": { version: "1.0.0" },
        "node_modules/x": { version: "1.0.0" },
      },
    });
    expect(
      resolveFrom(deep, "node_modules/a/node_modules/b/node_modules/c", "b"),
    ).toBe("node_modules/a/node_modules/b");
    expect(
      resolveFrom(deep, "node_modules/a/node_modules/b/node_modules/c", "x"),
    ).toBe("node_modules/x");
  });

  it("finds every copy of a package", () => {
    expect(copiesOf(lock, "tiny-net")).toEqual([
      "node_modules/tiny-net",
      "node_modules/@scope/tool/node_modules/tiny-net",
    ]);
  });

  it("finds the dependents that resolve to a copy, with their ranges", () => {
    expect(dependentsOf(lock, "node_modules/tiny-net")).toEqual([
      {
        path: "node_modules/app-lib",
        name: "app-lib",
        version: "2.1.0",
        range: "1.4.0",
      },
      {
        path: "node_modules/loose-dep",
        name: "loose-dep",
        version: "1.2.0",
        range: "^1.4.0",
      },
    ]);
    expect(
      dependentsOf(lock, "node_modules/@scope/tool/node_modules/tiny-net"),
    ).toEqual([
      {
        path: "node_modules/@scope/tool",
        name: "@scope/tool",
        version: "3.0.0",
        range: "~1.3.0",
      },
    ]);
  });

  it("names the root project package.json, with no version", () => {
    expect(dependentsOf(lock, "node_modules/app-lib")).toEqual([
      { path: "", name: "package.json", version: "", range: "^2.0.0" },
    ]);
  });

  it("reads a peer dependency's range", () => {
    const peers = parseLockfile({
      packages: {
        "node_modules/host": {
          version: "1.0.0",
          peerDependencies: { plugin: "^5.0.0" },
        },
        "node_modules/plugin": { version: "5.1.0" },
      },
    });
    expect(dependentsOf(peers, "node_modules/plugin")).toEqual([
      {
        path: "node_modules/host",
        name: "host",
        version: "1.0.0",
        range: "^5.0.0",
      },
    ]);
  });

  it("compares a version with a range, and an unreadable range takes nothing", () => {
    expect(doesAdmit("1.4.0", "1.4.0")).toBe(true);
    expect(doesAdmit("1.4.0", "1.4.1")).toBe(false);
    expect(doesAdmit("^1.4.0", "1.9.0")).toBe(true);
    expect(doesAdmit("npm:other@^1.0.0", "1.0.0")).toBe(false);
  });

  it("refuses a lockfile without packages", () => {
    expect(() => parseLockfile({ lockfileVersion: 3 })).toThrow();
  });
});

function dependabot(
  overrides: {
    number?: number;
    name?: string;
    scope?: "development" | "runtime" | null;
    severity?: string;
    range?: string;
    patched?: string | null;
    createdAt?: string;
    cve?: string | null;
    epss?: { percentage: number } | null;
  } = {},
): DependabotAlert {
  const patched = overrides.patched === undefined ? "1.4.1" : overrides.patched;
  return {
    number: overrides.number ?? 7,
    html_url: `https://example.test/dependabot/${String(overrides.number ?? 7)}`,
    created_at: overrides.createdAt ?? "2026-11-01T12:00:00Z",
    dependency: {
      package: { name: overrides.name ?? "tiny-net" },
      scope: overrides.scope === undefined ? "development" : overrides.scope,
    },
    security_advisory: {
      severity: overrides.severity ?? "high",
      summary: "an invented advisory",
      cve_id: overrides.cve === undefined ? "CVE-2000-9999" : overrides.cve,
      epss:
        overrides.epss === undefined ? { percentage: 0.015 } : overrides.epss,
    },
    security_vulnerability: {
      vulnerable_version_range: overrides.range ?? ">= 1.0.0, < 1.4.1",
      first_patched_version:
        patched === NOTHING ? NOTHING : { identifier: patched },
    },
  };
}

const KEV = parseKev({
  vulnerabilities: [{ cveID: "CVE-2000-0001" }, { cveID: "CVE-2000-0002" }],
});

function triaged(repo: string, alert: DependabotAlert): Triage {
  return triageDependabot(repo, alert, lock, KEV);
}

function exploitedIn(alert: DependabotAlert, kev: Kev | undefined) {
  return triageDependabot("app", alert, lock, kev).exploited;
}

function codeScanning(
  overrides: {
    number?: number;
    path?: string;
    level?: string | null;
    severity?: string | null;
  } = {},
): CodeScanningAlert {
  return {
    number: overrides.number ?? 3,
    html_url: `https://example.test/codeql/${String(overrides.number ?? 3)}`,
    created_at: "2026-11-01T12:00:00Z",
    rule: {
      id: "js/invented-rule",
      severity:
        overrides.severity === undefined ? "warning" : overrides.severity,
      security_severity_level:
        overrides.level === undefined ? "high" : overrides.level,
    },
    most_recent_instance: {
      location: { path: overrides.path ?? "src/a/b.ts", start_line: 12 },
    },
  };
}

describe("parsing the alert lists", () => {
  it("reads GitHub's range with semver", () => {
    expect(semverRange(">= 7.0.0, < 7.30.1")).toBe(">= 7.0.0 < 7.30.1");
    expect(semverRange("<= 0.24.2")).toBe("<= 0.24.2");
  });

  it("writes a range semver itself accepts", () => {
    expect(validRange(semverRange(">= 7.0.0, < 7.30.1"))).toBe(
      ">=7.0.0 <7.30.1",
    );
  });

  it("flattens --slurp's pages", () => {
    const pages = [[dependabot({ number: 1 })], [dependabot({ number: 2 })]];
    expect(parseDependabotAlerts(pages).map((alert) => alert.number)).toEqual([
      1, 2,
    ]);
    expect(
      parseCodeScanningAlerts([[codeScanning({ number: 4 })], []]).map(
        (alert) => alert.number,
      ),
    ).toEqual([4]);
  });

  it("refuses an alert missing what the classifier reads", () => {
    const broken = { ...dependabot(), security_vulnerability: undefined };
    expect(() => parseDependabotAlerts([[broken]])).toThrow();
    const bare = { ...codeScanning(), most_recent_instance: undefined };
    expect(() => parseCodeScanningAlerts([[bare]])).toThrow();
  });

  it("refuses a single page that was not slurped", () => {
    expect(() => parseDependabotAlerts([dependabot()])).toThrow();
  });
});

describe("why a Dependabot alert is open", () => {
  it("names each dependent whose range refuses the fix, and only those", () => {
    expect(dependabotWhere(dependabot(), lock)).toBe(
      "pinned: app-lib@2.1.0 wants 1.4.0; @scope/tool@3.0.0 wants ~1.3.0 (fixed in 1.4.1)",
    );
  });

  it("is awaiting an update when every dependent already takes the fix", () => {
    const alert = dependabot({ range: ">= 1.4.0, < 1.4.1" });
    const relaxed = parseLockfile({
      packages: {
        "node_modules/loose-dep": {
          version: "1.2.0",
          dependencies: { "tiny-net": "^1.4.0" },
        },
        "node_modules/tiny-net": { version: "1.4.0" },
      },
    });
    expect(dependabotWhere(alert, relaxed)).toBe(
      "awaiting-update: every dependent takes 1.4.1",
    );
  });

  it("looks only at the copies in the vulnerable range", () => {
    const alert = dependabot({ range: ">= 1.4.0, < 1.4.1" });
    expect(dependabotWhere(alert, lock)).toBe(
      "pinned: app-lib@2.1.0 wants 1.4.0 (fixed in 1.4.1)",
    );
  });

  it("says when no installed copy is vulnerable", () => {
    expect(dependabotWhere(dependabot({ range: "< 1.0.0" }), lock)).toBe(
      "not in the lockfile: closes on next scan",
    );
    expect(dependabotWhere(dependabot({ name: "not-here" }), lock)).toBe(
      "not in the lockfile: closes on next scan",
    );
  });

  it("says when there is no patched version", () => {
    expect(dependabotWhere(dependabot({ patched: NOTHING }), lock)).toBe(
      "no patched version yet",
    );
  });
});

describe("triage", () => {
  it("keys, describes and exposes a Dependabot alert by its scope", () => {
    const runtime = triaged("app", dependabot({ number: 9, scope: "runtime" }));
    expect(runtime).toMatchObject({
      key: "app/dependabot/9",
      tool: "dependabot",
      url: "https://example.test/dependabot/9",
      openedAt: "2026-11-01T12:00:00Z",
      severity: "high",
      what: "tiny-net (runtime): an invented advisory",
      exposed: true,
    });
    expect(triaged("app", dependabot()).exposed).toBe(false);
    expect(triaged("app", dependabot({ scope: NOTHING })).what).toBe(
      "tiny-net (unknown scope): an invented advisory",
    );
  });

  it("groups alerts held by the same pins, whatever their fix", () => {
    const first = triaged("app", dependabot({ number: 1 }));
    const later = triaged(
      "app",
      dependabot({ number: 2, range: ">= 1.0.0, < 1.4.2", patched: "1.4.2" }),
    );
    expect(later.where).toContain("(fixed in 1.4.2)");
    expect(later.group).toBe(first.group);
    const narrower = triaged(
      "app",
      dependabot({ number: 3, range: ">= 1.4.0, < 1.4.1" }),
    );
    expect(narrower.group).not.toBe(first.group);
    const otherRepo = triaged("site", dependabot({ number: 1 }));
    expect(otherRepo.group).not.toBe(first.group);
  });

  it("puts a path in its zone", () => {
    expect(zoneOf("src/x.ts")).toBe("shipped");
    expect(zoneOf("test/x.ts")).toBe("test");
    expect(zoneOf("e2e/x.ts")).toBe("test");
    expect(zoneOf("design/x.js")).toBe("archive");
    expect(zoneOf("plan/x.md")).toBe("archive");
    expect(zoneOf("scripts/x.ts")).toBe("tooling");
    expect(zoneOf("playwright.config.ts")).toBe("tooling");
    expect(zoneOf("docs/src/x.ts")).toBe("tooling");
  });

  it("keys, places and exposes a code-scanning alert by its zone", () => {
    expect(triageCodeScanning("app", codeScanning())).toEqual({
      key: "app/codeql/3",
      tool: "codeql",
      group: "app/codeql/3",
      url: "https://example.test/codeql/3",
      openedAt: "2026-11-01T12:00:00Z",
      severity: "high",
      what: "js/invented-rule",
      where: "shipped: src/a/b.ts:12",
      exposed: true,
      exploited: undefined,
    });
    expect(
      triageCodeScanning("app", codeScanning({ path: "scripts/x.ts" })).exposed,
    ).toBe(false);
  });

  it("falls back from the security level to the rule's severity", () => {
    expect(
      triageCodeScanning("app", codeScanning({ level: NOTHING })).severity,
    ).toBe("warning");
    expect(
      triageCodeScanning(
        "app",
        codeScanning({ level: NOTHING, severity: NOTHING }),
      ).severity,
    ).toBe("unrated");
  });
});

// What GitHub answers for one leaked secret, with the value and the links it
// would hold if `hide_secret` were forgotten.
const LEAK = {
  number: 6,
  created_at: "2026-11-07T12:00:00Z",
  secret_type: "invented_token",
  secret_type_display_name: "Invented Token",
  secret: "not-a-real-value",
  html_url: "https://example.test/secret/6",
};

describe("a leaked secret", () => {
  const [alert] = parseSecretAlerts([[LEAK]]);
  if (alert === undefined) throw new Error("no alert parsed");
  const leaked = triageSecret("app", alert);

  it("is named by its type, repo and number, and is urgent", () => {
    expect(leaked).toMatchObject({
      key: "app/secret/6",
      severity: "critical",
      what: "leaked secret: Invented Token",
      openedAt: "2026-11-07T12:00:00Z",
    });
    expect(windowDays(leaked)).toBe(1);
    expect(
      triageSecret("app", { ...alert, secret_type_display_name: NOTHING }).what,
    ).toBe("leaked secret: invented_token");
  });

  it("never carries the secret, or the link that shows it, into any output", () => {
    const plan = runOver([leaked], [], NOW, "sla");
    const written = JSON.stringify([plan, formatReport(plan, [])]);
    expect(written).toContain("app/secret/6");
    expect(written).not.toContain(LEAK.secret);
    expect(written).not.toContain("https://");
    expect(draftFor([leaked], NOW).title).toBe(
      "FIX NOW: Alert app/secret/6: leaked secret",
    );
  });

  it("is asked for without its value", () => {
    const repo = { owner: "someone", name: "app" };
    expect(listPath(repo, "secret")).toBe(
      "repos/someone/app/secret-scanning/alerts?state=open&per_page=100&hide_secret=true",
    );
    expect(listPath(repo, "codeql")).toBe(
      "repos/someone/app/code-scanning/alerts?state=open&per_page=100",
    );
  });

  it("refuses an alert with no type", () => {
    expect(() =>
      parseSecretAlerts([[{ ...LEAK, secret_type: undefined }]]),
    ).toThrow();
  });
});

describe("the repositories to read", () => {
  const app = { owner: "someone", name: "app" };

  it("adds the extra ones, by a space or a comma, to those named", () => {
    expect(reposToRead([app])).toEqual([app]);
    expect(reposToRead([app], "")).toEqual([app]);
    expect(reposToRead([app], " other/site.example, third/tool ")).toEqual([
      app,
      { owner: "other", name: "site.example" },
      { owner: "third", name: "tool" },
    ]);
  });

  it("refuses one without an owner, and one that reaches past a repository", () => {
    expect(() => reposToRead([app], "site")).toThrow("owner/name");
    expect(() => reposToRead([app], "other/site/actions")).toThrow(
      "owner/name",
    );
    expect(() => reposToRead([app], "other/site?x=1")).toThrow("owner/name");
  });

  it("refuses two with one name, whose alerts would share keys", () => {
    expect(() => reposToRead([app], "other/app")).toThrow("share a name");
  });
});

describe("a list a repository does not have", () => {
  it("is told from its own answer, and only for its own tool", () => {
    const codeOff =
      "gh: Code scanning is not enabled for this repository. Please enable code scanning in the repository settings. (HTTP 403)";
    const secretsOff =
      "gh: Secret scanning is disabled on this repository. (HTTP 404)";
    expect(whyMissing("app", "codeql", codeOff)).toEqual({
      kind: "off",
      text: "app: code scanning",
    });
    expect(whyMissing("app", "secret", secretsOff)).toEqual({
      kind: "off",
      text: "app: secret scanning",
    });
    expect(
      whyMissing("app", "codeql", "gh: no analysis found (HTTP 404)"),
    ).toEqual({
      kind: "unchecked",
      text: "app: code scanning has never run",
    });
    expect(whyMissing("app", "secret", codeOff)).toBeUndefined();
    expect(whyMissing("app", "codeql", secretsOff)).toBeUndefined();
  });

  it("is not what a real error says", () => {
    for (const stderr of [
      "",
      "gh: Not Found (HTTP 404)",
      "gh: Resource not accessible by personal access token (HTTP 403)",
      "gh: Bad Gateway (HTTP 502)",
    ]) {
      expect(whyMissing("app", "codeql", stderr)).toBeUndefined();
      expect(whyMissing("app", "secret", stderr)).toBeUndefined();
    }
  });
});

function triage(overrides: Partial<Triage> = {}): Triage {
  return {
    key: "app/dependabot/1",
    tool: "dependabot",
    url: "https://example.test/1",
    openedAt: "2026-11-01T00:00:00Z",
    severity: "medium",
    what: "tiny-net (development): an invented advisory",
    where: "pinned: app-lib@2.1.0 wants 1.4.0 (fixed in 1.4.1)",
    exposed: false,
    exploited: { kev: "not listed", epss: 0.015 },
    group: "g1",
    ...overrides,
  };
}

describe("windows", () => {
  it("gives an exposed high or critical alert 14 days, any other 30", () => {
    expect(windowDays(triage({ exposed: true, severity: "high" }))).toBe(14);
    expect(windowDays(triage({ exposed: true, severity: "critical" }))).toBe(
      14,
    );
    expect(windowDays(triage({ exposed: true, severity: "medium" }))).toBe(30);
    expect(windowDays(triage({ exposed: false, severity: "high" }))).toBe(30);
    expect(windowDays(triage({ exposed: false, severity: "critical" }))).toBe(
      30,
    );
  });

  it("counts whole days", () => {
    const now = new Date("2026-11-08T00:00:00Z");
    expect(ageDays("2026-11-01T00:00:00Z", now)).toBe(7);
    expect(ageDays("2026-11-01T00:00:01Z", now)).toBe(6);
  });
});

const LAST_PAGE = { hasNextPage: false, endCursor: NOTHING };

function draftsPage(
  nodes: readonly unknown[],
  pageInfo: { hasNextPage: boolean; endCursor: string | null } = LAST_PAGE,
) {
  return { data: { node: { items: { pageInfo, nodes } } } };
}

describe("reading the Project's drafts", () => {
  it("keeps drafts with key lines, with every key and the Done status", () => {
    const page = parseDraftsPage(
      draftsPage([
        {
          status: { name: "Done" },
          content: {
            __typename: "DraftIssue",
            id: "DI_1",
            title: "Alert one",
            body: "alert-key: app/dependabot/1\nalert-key: app/dependabot/2\n\ntext",
          },
        },
        {
          status: NOTHING,
          content: {
            __typename: "DraftIssue",
            id: "DI_2",
            title: "Alert two",
            body: "intro\nalert-key: app/codeql/3",
          },
        },
        {
          status: NOTHING,
          content: {
            __typename: "DraftIssue",
            id: "DI_3",
            title: "unrelated",
            body: "no key; alert-key: inline/not/a-line",
          },
        },
        {
          status: NOTHING,
          content: { __typename: "Issue", body: "alert-key: app/x/1" },
        },
        { status: NOTHING, content: NOTHING },
      ]),
    );
    expect(page.drafts).toEqual([
      {
        id: "DI_1",
        keys: ["app/dependabot/1", "app/dependabot/2"],
        title: "Alert one",
        body: "alert-key: app/dependabot/1\nalert-key: app/dependabot/2\n\ntext",
        done: true,
      },
      {
        id: "DI_2",
        keys: ["app/codeql/3"],
        title: "Alert two",
        body: "intro\nalert-key: app/codeql/3",
        done: false,
      },
    ]);
    expect(page.next).toBeUndefined();
  });

  it("follows the cursor only while there is a next page", () => {
    expect(
      parseDraftsPage(draftsPage([], { hasNextPage: true, endCursor: "c2" }))
        .next,
    ).toBe("c2");
    expect(
      parseDraftsPage(draftsPage([], { hasNextPage: false, endCursor: "c2" }))
        .next,
    ).toBeUndefined();
  });

  it("refuses an answer with no data", () => {
    expect(() => parseDraftsPage({ errors: [{ message: "nope" }] })).toThrow();
  });
});

describe("a draft's text", () => {
  it("carries a key line per alert and the earliest due date", () => {
    const urgent = triage({
      key: "app/dependabot/2",
      exposed: true,
      severity: "high",
      openedAt: "2026-11-10T00:00:00Z",
    });
    const text = draftFor([triage(), urgent], NOW);
    expect(text.title).toBe(
      "Alert app/dependabot/1 and 1 more: tiny-net (development)",
    );
    expect(text.body.split("\n").slice(0, 4)).toEqual([
      "alert-key: app/dependabot/1",
      "alert-key: app/dependabot/2",
      "",
      "Resolve by 2026-11-24.",
    ]);
    expect(text.body).toContain(
      "- medium, opened 2026-11-01: tiny-net (development): an invented advisory\n  pinned: app-lib@2.1.0 wants 1.4.0 (fixed in 1.4.1)\n  EPSS 1.50%, KEV not listed\n  https://example.test/1",
    );
    expect(text.body).toContain("Disposition: the coordinator writes it here");
  });

  it("titles a single alert without a count", () => {
    expect(
      draftFor([triage({ key: "app/codeql/3", what: "js/invented-rule" })], NOW)
        .title,
    ).toBe("Alert app/codeql/3: js/invented-rule");
  });
});

function draft(overrides: Partial<Draft> = {}): Draft {
  return {
    id: "DI_1",
    keys: ["app/dependabot/1"],
    title: "Alert app/dependabot/1: tiny-net",
    body: "alert-key: app/dependabot/1",
    done: false,
    ...overrides,
  };
}

const NOW = new Date("2026-11-08T00:00:00Z");

const ALL_READ = new Set(["app/dependabot", "app/codeql", "app/secret"]);

function runOver(
  triages: readonly Triage[],
  drafts: readonly Draft[],
  now: Date,
  mode: Mode,
  read: ReadonlySet<string> = ALL_READ,
) {
  return planRun(triages, drafts, now, mode, read);
}

describe("what a run writes", () => {
  const fresh = triage({
    key: "app/dependabot/5",
    group: "g5",
    openedAt: "2026-11-02T00:00:00Z",
  });
  const weekOld = triage({ openedAt: "2026-11-01T00:00:00Z" });
  const sameGroup = triage({
    key: "app/dependabot/2",
    openedAt: "2026-11-01T00:00:00Z",
  });

  it("writes nothing in list mode", () => {
    const plan = runOver([fresh, weekOld], [], NOW, "list");
    expect(plan.create).toEqual([]);
    expect(plan.mark).toEqual([]);
    expect(plan.rows.map((row) => row.state)).toEqual([
      "untriaged",
      "untriaged",
    ]);
  });

  it("drafts every untriaged alert at wave start, one draft per group", () => {
    const plan = runOver([fresh, weekOld, sameGroup], [], NOW, "draft");
    expect(plan.create.map((text) => text.title)).toEqual([
      "Alert app/dependabot/5: tiny-net (development)",
      "Alert app/dependabot/1 and 1 more: tiny-net (development)",
    ]);
  });

  it("drafts an ordinary alert once it is a week old in the daily run", () => {
    const plan = runOver([fresh, weekOld], [], NOW, "sla");
    expect(plan.create.map((text) => text.title)).toEqual([
      "Alert app/dependabot/1: tiny-net (development)",
    ]);
  });

  it("drafts an urgent alert the first time the daily run sees it", () => {
    const today = { openedAt: "2026-11-08T00:00:00Z", exposed: true };
    const high = triage({ ...today, severity: "high" });
    const leak = triage({
      ...today,
      key: "app/secret/6",
      tool: "secret",
      group: "app/secret/6",
      what: "leaked secret: Invented Token",
    });
    const medium = triage({ ...today, key: "app/dependabot/8", group: "g8" });
    const plan = runOver([high, leak, medium], [], NOW, "sla");
    expect(plan.create.map((text) => text.title)).toEqual([
      "Alert app/dependabot/1: tiny-net (development)",
      "FIX NOW: Alert app/secret/6: leaked secret",
    ]);
    expect(runOver([high, leak], [], NOW, "list").create).toEqual([]);
  });

  it("writes nothing on a day with nothing new, however urgent the drafts", () => {
    const high = triage({
      openedAt: "2026-11-07T00:00:00Z",
      exposed: true,
      severity: "high",
    });
    const plan = runOver([high], [draft()], NOW, "sla");
    expect([plan.create, plan.mark]).toEqual([[], []]);
  });

  it("never drafts an alert a draft already names", () => {
    const plan = runOver([weekOld, sameGroup], [draft()], NOW, "draft");
    expect(plan.create.map((text) => text.title)).toEqual([
      "Alert app/dependabot/2: tiny-net (development)",
    ]);
    expect(plan.rows.map((row) => row.state)).toEqual(["triaged", "untriaged"]);
  });

  it("marks a draft once its alert reaches its window, in the daily run only", () => {
    const due = triage({ openedAt: "2026-10-09T00:00:00Z" });
    const almost = triage({ openedAt: "2026-10-10T00:00:00Z" });
    expect(runOver([almost], [draft()], NOW, "sla").mark).toEqual([]);
    expect(runOver([due], [draft()], NOW, "draft").mark).toEqual([]);
    expect(runOver([due], [draft()], NOW, "sla").mark).toEqual([
      {
        id: "DI_1",
        title: "Alert app/dependabot/1: tiny-net",
        body: "alert-key: app/dependabot/1\n\npast-window: 2026-11-08",
      },
    ]);
    expect(runOver([due], [draft()], NOW, "sla").rows[0]?.state).toBe(
      "past window",
    );
  });

  it("marks a draft once, however many of its alerts are past", () => {
    const both = draft({ keys: ["app/dependabot/1", "app/dependabot/2"] });
    const old = { openedAt: "2026-09-01T00:00:00Z" };
    const plan = runOver(
      [triage(old), triage({ ...old, key: "app/dependabot/2" })],
      [both],
      NOW,
      "sla",
    );
    expect(plan.mark).toHaveLength(1);
    const marked = draft({
      body: "alert-key: app/dependabot/1\n\npast-window: 2026-11-01",
    });
    expect(runOver([triage(old)], [marked], NOW, "sla").mark).toEqual([]);
  });

  it("lists open drafts none of whose alerts is still open", () => {
    const closed = draft({ id: "DI_9", keys: ["app/dependabot/99"] });
    const finished = draft({
      id: "DI_8",
      keys: ["app/dependabot/98"],
      done: true,
    });
    const partly = draft({
      id: "DI_7",
      keys: ["app/dependabot/1", "app/dependabot/97"],
    });
    const plan = runOver([weekOld], [closed, finished, partly], NOW, "list");
    expect(plan.stale.map((stale) => stale.id)).toEqual(["DI_9"]);
  });

  it("does not call a draft closed when its list was not read", () => {
    const closed = draft({ id: "DI_9", keys: ["app/dependabot/99"] });
    const other = draft({ id: "DI_6", keys: ["elsewhere/dependabot/4"] });
    expect(
      runOver([], [closed, other], NOW, "list").stale.map((stale) => stale.id),
    ).toEqual(["DI_9"]);
    const codeOnly = new Set(["app/codeql"]);
    expect(runOver([], [closed], NOW, "list", codeOnly).stale).toEqual([]);
  });
});

describe("fix now", () => {
  const listed: Exploited = { kev: "listed", epss: 0.001 };
  const likely: Exploited = { kev: "not listed", epss: 0.2 };
  const unlikely: Exploited = { kev: "not listed", epss: 0.1999 };
  const today = { openedAt: "2026-11-08T00:00:00Z", severity: "low" };

  it("reads KEV and EPSS for an alert, and says what it does not know", () => {
    expect(exploitedIn(dependabot({ cve: "CVE-2000-0002" }), KEV)).toEqual({
      kev: "listed",
      epss: 0.015,
    });
    expect(exploitedIn(dependabot(), KEV)?.kev).toBe("not listed");
    expect(
      exploitedIn(dependabot({ cve: NOTHING, epss: NOTHING }), KEV),
    ).toEqual({
      kev: "unknown",
      epss: undefined,
    });
    expect(
      exploitedIn(dependabot({ cve: "CVE-2000-0002" }), undefined)?.kev,
    ).toBe("not checked");
  });

  it("refuses a KEV list it cannot trust", () => {
    expect(() => parseKev({ vulnerabilities: [] })).toThrow();
    expect(() => parseKev({ vulnerabilities: [{ cve: "x" }] })).toThrow();
    expect(() => parseKev({ error: "unavailable" })).toThrow();
  });

  it("refuses an EPSS that is not a probability", () => {
    expect(() =>
      parseDependabotAlerts([[dependabot({ epss: { percentage: 12 } })]]),
    ).toThrow();
  });

  it("is a listed CVE or an EPSS of 0.20, whatever the severity or scope", () => {
    expect(windowDays(triage({ ...today, exploited: listed }))).toBe(1);
    expect(windowDays(triage({ ...today, exploited: likely }))).toBe(1);
    expect(windowDays(triage({ ...today, exploited: unlikely }))).toBe(30);
    const unknown: Exploited = { kev: "unknown", epss: undefined };
    expect(windowDays(triage({ ...today, exploited: unknown }))).toBe(30);
  });

  it("is drafted on first sight, apart from its group, due in a day", () => {
    const plan = runOver(
      [
        triage({ ...today, exploited: listed }),
        triage({
          key: "app/dependabot/2",
          openedAt: "2026-11-01T00:00:00Z",
        }),
      ],
      [],
      NOW,
      "sla",
    );
    expect(plan.create.map((text) => text.title)).toEqual([
      "FIX NOW: Alert app/dependabot/1: tiny-net (development)",
      "Alert app/dependabot/2: tiny-net (development)",
    ]);
    expect(plan.create[0]?.body.split("\n").slice(0, 4)).toEqual([
      "alert-key: app/dependabot/1",
      "fix-now: 2026-11-08",
      "",
      "Resolve by 2026-11-09.",
    ]);
    expect(plan.create[0]?.body).toContain("EPSS 0.10%, KEV listed");
  });

  it("marks a draft once when its alert becomes one, then when a day has passed", () => {
    const old = triage({ exploited: likely, openedAt: "2026-10-20T00:00:00Z" });
    const [first] = runOver([old], [draft()], NOW, "sla").mark;
    expect(first).toEqual({
      id: "DI_1",
      title: "FIX NOW: Alert app/dependabot/1: tiny-net",
      body: "alert-key: app/dependabot/1\n\nfix-now: 2026-11-08",
    });
    const marked = draft(first);
    const sameDay = new Date("2026-11-08T23:00:00Z");
    expect(runOver([old], [marked], sameDay, "sla").mark).toEqual([]);
    const nextDay = new Date("2026-11-09T00:00:00Z");
    const [second] = runOver([old], [marked], nextDay, "sla").mark;
    expect(second?.title).toBe(first?.title);
    expect(second?.body).toContain("past-window: 2026-11-09");
    expect(runOver([old], [draft(second)], nextDay, "sla").mark).toEqual([]);
  });

  it("comes first in the report, with its state", () => {
    const plan = runOver(
      [
        triage({ openedAt: "2026-09-01T00:00:00Z" }),
        triage({ ...today, key: "app/dependabot/2", exploited: listed }),
      ],
      [],
      NOW,
      "list",
    );
    expect(formatReport(plan, []).split("\n").slice(0, 5)).toEqual([
      "FIX NOW (1)",
      "  app/dependabot/2  low  0/1d  untriaged  tiny-net (development): an invented advisory",
      "      pinned: app-lib@2.1.0 wants 1.4.0 (fixed in 1.4.1)",
      "      EPSS 0.10%, KEV listed",
      "past window (1)",
    ]);
  });

  it("never shows an unknown score as zero", () => {
    const plan = runOver(
      [triage({ exploited: { kev: "not checked", epss: undefined } })],
      [],
      NOW,
      "list",
    );
    expect(formatReport(plan, [])).toContain("EPSS unknown, KEV not checked");
  });
});

describe("the report", () => {
  it("tells a list that is off from one that could not be checked, even when all else is clean", () => {
    const report = formatReport(runOver([], [], NOW, "list"), [
      { kind: "off", text: "app: secret scanning" },
      { kind: "unchecked", text: "KEV not checked: it did not load" },
    ]);
    expect(report.split("\n")).toEqual([
      "no open alerts",
      "COULD NOT BE CHECKED (1)",
      "  KEV not checked: it did not load",
      "off for this repo (1)",
      "  app: secret scanning",
    ]);
  });

  it("prints the worst state first, then the drafts to close", () => {
    const plan = runOver(
      [
        triage({ key: "app/dependabot/3", openedAt: "2026-11-07T00:00:00Z" }),
        triage({ openedAt: "2026-09-01T00:00:00Z" }),
      ],
      [
        draft({
          id: "DI_9",
          keys: ["app/codeql/9"],
          title: "Alert app/codeql/9: rule",
        }),
      ],
      NOW,
      "list",
    );
    expect(formatReport(plan, []).split("\n")).toEqual([
      "past window (1)",
      "  app/dependabot/1  medium  68/30d  tiny-net (development): an invented advisory",
      "      pinned: app-lib@2.1.0 wants 1.4.0 (fixed in 1.4.1)",
      "      EPSS 1.50%, KEV not listed",
      "untriaged (1)",
      "  app/dependabot/3  medium  1/30d  tiny-net (development): an invented advisory",
      "      pinned: app-lib@2.1.0 wants 1.4.0 (fixed in 1.4.1)",
      "      EPSS 1.50%, KEV not listed",
      "drafts whose alerts closed (1)",
      "  Alert app/codeql/9: rule",
    ]);
  });

  it("says so when nothing is open", () => {
    expect(formatReport(runOver([], [], NOW, "list"), [])).toBe(
      "no open alerts",
    );
  });
});
