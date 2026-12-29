import { drizzle } from "drizzle-orm/d1";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import { cronCheckpoints, rateLimits } from "../../src/db/schema-core";
import { env } from "../../src/env";
import { PUBLIC_ORIGIN } from "../../src/lib/public-origin";
import { healthResponse } from "../../src/modules/ops/desk";
import {
  deploymentConfig,
  doesFailHealth,
  isNamedByDigest,
} from "../../src/modules/ops/desk/deployment-config";
import {
  checkDeploymentConfig,
  checkHealth,
} from "../../src/modules/ops/desk/health";
import { cronPeriods } from "../../src/modules/ops/desk/crons";
import { nowSeconds } from "../../src/lib/now";
import { sentItems } from "./sent-items";

/**
 * `/health` is read by whatever pages when this app is down — an uptime
 * check; nothing restarts a Worker on its answer —
 * so the answer that matters is the *unhealthy* one — and nothing ever
 * asked for it. Every mutant here survived on the happy path: the three
 * checks could start life as `"ok"` instead of `"failed"`, and `every`
 * could become `some`, and a report saying `ok: true` with two dead
 * databases would have passed.
 */

// Every case starts from a configured deployment, so a binding failure is
// the only thing making a report unhealthy — the configuration cases below
// take the var away themselves.
const CONFIGURED_URL: unknown = env.BETTER_AUTH_URL;

beforeEach(() => {
  Reflect.set(env, "BETTER_AUTH_URL", "https://dialed.test");
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.set(env, "BETTER_AUTH_URL", CONFIGURED_URL);
});

describe("checkHealth when something is down", () => {
  it("fails the whole report when the core database is unreachable", async () => {
    // `some` instead of `every` is the mutant this catches: two working
    // bindings would carry a dead one.
    vi.spyOn(env.DIALED_CORE, "prepare").mockImplementation(() => {
      throw new Error("D1 unreachable");
    });

    const report = await checkHealth();

    expect(report.checks.coreDb).toBe("failed");
    expect(report.checks.weatherDb).toBe("ok");
    expect(report.ok).toBe(false);
  });

  it("fails the whole report when the weather database is unreachable", async () => {
    vi.spyOn(env.DIALED_WEATHER, "prepare").mockImplementation(() => {
      throw new Error("D1 unreachable");
    });

    const report = await checkHealth();

    expect(report.checks.weatherDb).toBe("failed");
    expect(report.checks.coreDb).toBe("ok");
    expect(report.ok).toBe(false);
  });

  it("fails the whole report when media storage is unreachable", async () => {
    vi.spyOn(env.MEDIA, "head").mockRejectedValue(new Error("R2 unreachable"));

    const report = await checkHealth();

    expect(report.checks.media).toBe("failed");
    expect(report.ok).toBe(false);
  });

  it("reports every failure at once rather than stopping at the first", async () => {
    // A restart loop wants the whole picture; a report that gives up after
    // the first failure makes the second look healthy.
    vi.spyOn(env.DIALED_CORE, "prepare").mockImplementation(() => {
      throw new Error("D1 unreachable");
    });
    vi.spyOn(env.MEDIA, "head").mockRejectedValue(new Error("R2 unreachable"));

    const report = await checkHealth();

    expect(report.checks).toStrictEqual({
      coreDb: "failed",
      weatherDb: "ok",
      media: "failed",
    });
  });
});

describe("what a healthy report says", () => {
  it("stamps `at` in epoch seconds, not milliseconds", async () => {
    const before = nowSeconds();

    const report = await checkHealth();

    expect(report.at).toBeGreaterThanOrEqual(before - 5);
    expect(report.at).toBeLessThanOrEqual(before + 5);
  });

  it("names the Worker version that answered, for a deploy's smoke test (design 186)", async () => {
    const report = await checkHealth();

    expect(report.version).toBe(env.CF_VERSION_METADATA.id);
    expect(report.version).not.toBe("");
  });
});

describe("required configuration (OPS-4)", () => {
  const ORIGINAL: unknown = env.BETTER_AUTH_URL;

  afterEach(() => {
    Reflect.set(env, "BETTER_AUTH_URL", ORIGINAL);
  });

  it("names a missing BETTER_AUTH_URL, and is not healthy without it", async () => {
    Reflect.deleteProperty(env, "BETTER_AUTH_URL");

    const report = await checkHealth();

    expect(report.missing).toStrictEqual(["BETTER_AUTH_URL"]);
    expect(report.ok).toBe(false);
  });

  it("treats an empty BETTER_AUTH_URL as missing", async () => {
    Reflect.set(env, "BETTER_AUTH_URL", "");

    const report = await checkHealth();

    expect(report.missing).toStrictEqual(["BETTER_AUTH_URL"]);
  });

  it("is healthy with every binding up and nothing missing", async () => {
    Reflect.set(env, "BETTER_AUTH_URL", "https://dialed.run");

    const report = await checkHealth();

    expect(report.missing).toStrictEqual([]);
    expect(report.checks).toStrictEqual({
      coreDb: "ok",
      weatherDb: "ok",
      media: "ok",
    });
    expect(report.ok).toBe(true);
  });
});

describe("the unsubscribe secret (task 126)", () => {
  const ORIGINAL: unknown = env.UNSUBSCRIBE_SECRET;

  afterEach(() => {
    Reflect.set(env, "UNSUBSCRIBE_SECRET", ORIGINAL);
  });

  it("names a missing UNSUBSCRIBE_SECRET, and is not healthy without it", async () => {
    Reflect.deleteProperty(env, "UNSUBSCRIBE_SECRET");

    const report = await checkHealth();

    expect(report.missing).toStrictEqual(["UNSUBSCRIBE_SECRET"]);
    expect(report.ok).toBe(false);
  });
});

describe("the auth signing secret", () => {
  const ORIGINAL: unknown = env.BETTER_AUTH_SECRET;

  afterEach(() => {
    Reflect.set(env, "BETTER_AUTH_SECRET", ORIGINAL);
  });

  it("names a missing BETTER_AUTH_SECRET, and is not healthy without it", async () => {
    Reflect.deleteProperty(env, "BETTER_AUTH_SECRET");

    const report = await checkHealth();

    expect(report.missing).toStrictEqual(["BETTER_AUTH_SECRET"]);
    expect(report.ok).toBe(false);
  });
});

const HOUR = 3600;
const NOW = 1_800_000_000;

async function lastRan(cronName: string, at: number): Promise<void> {
  await drizzle(env.DIALED_CORE)
    .insert(cronCheckpoints)
    .values({ cronName, lastRunAt: at });
}

describe("crons that have stopped (design 162)", () => {
  beforeEach(async () => {
    await drizzle(env.DIALED_CORE).delete(cronCheckpoints);
    vi.spyOn(Date, "now").mockReturnValue(NOW * 1000);
  });

  it("reads each cron's period from its schedule", () => {
    expect(cronPeriods).toStrictEqual([
      { name: "daily-digest", periodS: 24 * HOUR },
      { name: "weather-retry", periodS: HOUR },
      { name: "enrichment-retry", periodS: HOUR },
      { name: "screening-retry", periodS: HOUR },
    ]);
  });

  it("names a cron two periods behind, and is not healthy", async () => {
    await lastRan("weather-retry", NOW - 2 * HOUR - 1);
    // Exactly two periods is one firing late, not stopped.
    await lastRan("enrichment-retry", NOW - 2 * HOUR);
    await lastRan("daily-digest", NOW - 47 * HOUR);
    // Never ran: a fresh deployment, not a stopped cron.

    const report = await checkHealth();

    expect(report.staleCrons).toStrictEqual(["weather-retry"]);
    expect(report.ok).toBe(false);
  });

  it("names a daily cron two days behind", async () => {
    await lastRan("daily-digest", NOW - 48 * HOUR - 1);

    const report = await checkHealth();

    expect(report.staleCrons).toStrictEqual(["daily-digest"]);
  });

  it("ignores a heartbeat row that is not a cron", async () => {
    // The digest's own marks share the table.
    await lastRan("unknown", NOW - 100 * HOUR);

    const report = await checkHealth();

    expect(report.staleCrons).toStrictEqual([]);
    expect(report.ok).toBe(true);
  });

  it("leaves staleness to the database check when it cannot read", async () => {
    vi.spyOn(env.DIALED_CORE, "prepare").mockImplementation(() => {
      throw new Error("D1 unreachable");
    });

    const report = await checkHealth();

    expect(report.staleCrons).toStrictEqual([]);
    expect(report.checks.coreDb).toBe("failed");
  });
});

/**
 * Set one deployment value for a test, and put it back after.
 */
function withValue(name: string, value: string | undefined): () => void {
  const original: unknown = Reflect.get(env, name);
  if (value === undefined) Reflect.deleteProperty(env, name);
  else Reflect.set(env, name, value);
  return () => {
    Reflect.set(env, name, original);
  };
}

/**
Who the route says is asking: `undefined` when nobody is signed in.
*/
function viewer(id: string | undefined): () => Promise<string | undefined> {
  return () => Promise.resolve(id);
}

describe("every deployment value, set or missing (design 237)", () => {
  it("names every value in the list, and only those", async () => {
    const report = await checkHealth();

    expect(Object.keys(report.config)).toStrictEqual(
      deploymentConfig.map((value) => value.name),
    );
  });

  it("says set or missing, never the value", async () => {
    const restore = [
      withValue("TAKEDOWN_SECRET", "a-value-health-must-not-print"),
      withValue("CLOSED_ADDRESS_SECRET", undefined),
      withValue("GOOGLE_CLIENT_ID", ""),
    ];
    try {
      const report = await checkHealth();

      expect(report.config.TAKEDOWN_SECRET).toBe("set");
      expect(report.config.CLOSED_ADDRESS_SECRET).toBe("missing");
      // Empty is missing, as `missing` has always read it.
      expect(report.config.GOOGLE_CLIENT_ID).toBe("missing");
      expect(JSON.stringify(report)).not.toContain(
        "a-value-health-must-not-print",
      );
    } finally {
      for (const undo of restore) undo();
    }
  });

  it("stays healthy when a value that does not fail health is missing", async () => {
    const restore = withValue("TAKEDOWN_SECRET", undefined);
    try {
      const report = await checkHealth();

      expect(report.config.TAKEDOWN_SECRET).toBe("missing");
      expect(report.missing).toStrictEqual([]);
      expect(report.ok).toBe(true);
    } finally {
      restore();
    }
  });
});

describe("who is told why (owner, 2026-11-17)", () => {
  const OPERATOR = "operator-health";
  const AT = 1_800_000_000;

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(AT * 1000);
  });

  it("answers a stranger with ok, version and at, and nothing else", async () => {
    const restore = withValue("ADMIN_USER_IDS", OPERATOR);
    try {
      const response = await healthResponse(viewer("someone-else"));
      const body: unknown = await response.json();

      expect(response.status).toBe(200);
      expect(body).toStrictEqual({
        ok: true,
        version: env.CF_VERSION_METADATA.id,
        at: AT,
      });
    } finally {
      restore();
    }
  });

  it("answers a signed-out viewer as a stranger, even with no operators", async () => {
    const restore = withValue("ADMIN_USER_IDS", undefined);
    try {
      const response = await healthResponse(viewer(undefined));
      const body: unknown = await response.json();

      expect(body).toStrictEqual({
        ok: true,
        version: env.CF_VERSION_METADATA.id,
        at: AT,
      });
    } finally {
      restore();
    }
  });

  it("answers a stranger 503 when unhealthy, without saying why", async () => {
    const restore = [
      withValue("ADMIN_USER_IDS", OPERATOR),
      withValue("UNSUBSCRIBE_SECRET", undefined),
    ];
    try {
      const response = await healthResponse(viewer("someone-else"));
      const body: unknown = await response.json();

      expect(response.status).toBe(503);
      expect(body).toMatchObject({ ok: false });
      expect(JSON.stringify(body)).not.toContain("UNSUBSCRIBE_SECRET");
    } finally {
      for (const undo of restore) undo();
    }
  });

  it("tells an operator everything", async () => {
    const restore = [
      withValue("ADMIN_USER_IDS", OPERATOR),
      withValue("UNSUBSCRIBE_SECRET", undefined),
    ];
    try {
      const response = await healthResponse(viewer(OPERATOR));
      const body: unknown = await response.json();

      expect(response.status).toBe(503);
      expect(body).toMatchObject({
        ok: false,
        checks: { coreDb: "ok", weatherDb: "ok", media: "ok" },
        missing: ["UNSUBSCRIBE_SECRET"],
        staleCrons: [],
        version: env.CF_VERSION_METADATA.id,
        config: { UNSUBSCRIBE_SECRET: "missing", ADMIN_USER_IDS: "set" },
      });
    } finally {
      for (const undo of restore) undo();
    }
  });
});

function health(ask = viewer("someone-else")): Promise<Response> {
  return healthResponse(ask);
}

async function healthStatus(): Promise<number> {
  const response = await health();
  return response.status;
}

/**
What was logged: with no DSN, a Sentry report is a console line.
*/
function logged(): MockInstance<typeof console.error> {
  return vi.spyOn(console, "error").mockReturnValue();
}

/**
Every value's name, by whether production is unhealthy without it.
*/
function names(isNeeded: boolean): string[] {
  return deploymentConfig
    .filter((value) => doesFailHealth(value, true) === isNeeded)
    .map((value) => value.name);
}

describe("a deployment missing a value it needs (#2441)", () => {
  const db = drizzle(env.DIALED_CORE);
  let restore: (() => void)[] = [];

  /**
  Set a value for this test; the last one set is the first put back.
  */
  function set(name: string, value: string | undefined): void {
    restore.unshift(withValue(name, value));
  }

  beforeEach(async () => {
    await db.delete(rateLimits);
    // Production as it should be: every value it needs, and nothing else.
    for (const name of names(true)) set(name, `set-${name}`);
    for (const name of names(false)) set(name, undefined);
    set("BETTER_AUTH_URL", PUBLIC_ORIGIN);
  });

  afterEach(() => {
    for (const undo of restore) undo();
    restore = [];
  });

  it("is healthy with every value it needs, whatever else is missing, and reports nothing", async () => {
    const lines = logged();

    const response = await health();

    expect(names(false)).toContain("SENTRY_DSN");
    expect(response.status).toBe(200);
    expect(lines).not.toHaveBeenCalled();
  });

  it("refuses a release without any one of them, or with it blank", async () => {
    logged();
    const needed = names(true);

    expect(needed).toContain("TAKEDOWN_SECRET");
    for (const name of needed) {
      for (const value of [undefined, ""]) {
        set(name, value);

        const response = await health();
        const report = await checkHealth();

        expect(response.status, `${name}: ${String(value)}`).toBe(503);
        expect(report.missing).toStrictEqual([name]);
        // Put it back, so the next one is missing alone.
        restore.shift()?.();
      }
    }
  });

  it("asks less of a deployment that is not production", async () => {
    set("BETTER_AUTH_URL", "http://localhost:3000");
    set("TURNSTILE_SECRET_KEY", undefined);

    expect(await healthStatus()).toBe(200);
  });

  it("names what is missing in one report an hour, and never to a stranger", async () => {
    const lines = logged();
    set("TAKEDOWN_SECRET", undefined);
    set("OPENAI_API_KEY", undefined);

    const response = await health();
    const body = await response.text();
    await health();

    expect(body).not.toMatch(/TAKEDOWN_SECRET|OPENAI_API_KEY/u);
    expect(lines).toHaveBeenCalledExactlyOnceWith(
      "[sentry-disabled]",
      { surface: "health", version: env.CF_VERSION_METADATA.id },
      new Error(
        "Settings this deployment needs are missing: OPENAI_API_KEY, TAKEDOWN_SECRET",
      ),
    );
  });

  it("groups the report by the names missing, and sends no setting's value", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}"));
    set("SENTRY_DSN", "https://abc123@o1.ingest.sentry.io/42");
    set("TAKEDOWN_SECRET", undefined);
    set("OPENAI_API_KEY", undefined);

    await health();
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalled();
    });

    const items = sentItems(fetchSpy);
    expect(items).toContainEqual(
      expect.objectContaining({
        fingerprint: ["health-missing", "OPENAI_API_KEY, TAKEDOWN_SECRET"],
      }),
    );
    const sent = JSON.stringify(items);
    for (const name of names(true)) expect(sent).not.toContain(`set-${name}`);
  });

  it("reports again when the names change, and when the hour is over", async () => {
    const lines = logged();
    const now = nowSeconds();
    set("TAKEDOWN_SECRET", undefined);
    await health();
    set("OPENAI_API_KEY", undefined);
    await health();
    expect(lines).toHaveBeenCalledTimes(2);

    vi.spyOn(Date, "now").mockReturnValue((now + 3700) * 1000);
    await health();

    expect(lines).toHaveBeenCalledTimes(3);
  });

  it("logs the names when the count cannot be made", async () => {
    const lines = logged();
    set("TAKEDOWN_SECRET", undefined);
    vi.spyOn(env.DIALED_CORE, "prepare").mockImplementation(() => {
      throw new Error("D1 unreachable");
    });

    const response = await health();

    expect(response.status).toBe(503);
    expect(lines).toHaveBeenCalledExactlyOnceWith(
      "[health-missing]",
      { surface: "health", version: env.CF_VERSION_METADATA.id },
      new Error("Settings this deployment needs are missing: TAKEDOWN_SECRET"),
    );
  });

  it.each(["BETTER_AUTH_URL", "BETTER_AUTH_SECRET"])(
    "still names %s, without which auth cannot say who is asking",
    async (name) => {
      const lines = logged();
      set(name, undefined);
      const refusal = new Error(`${name} is not set: auth will not start`);

      const response = await health(() => Promise.reject(refusal));

      expect(response.status).toBe(503);
      expect(lines).toHaveBeenCalledWith(
        "[sentry-disabled]",
        { surface: "health" },
        refusal,
      );
      expect(lines).toHaveBeenCalledWith(
        "[sentry-disabled]",
        { surface: "health", version: env.CF_VERSION_METADATA.id },
        new Error(`Settings this deployment needs are missing: ${name}`),
      );
    },
  );

  it("is not healthy while auth cannot say who is asking, with nothing missing", async () => {
    logged();

    const response = await health(() => Promise.reject(new Error("auth down")));

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false });
  });
});

describe("the digest's config lines (design 237)", () => {
  it("names a missing value the plan needs, with its level", () => {
    const restore = withValue("CLOSED_ADDRESS_SECRET", undefined);
    try {
      const lines: string[] = [];

      checkDeploymentConfig(lines);

      expect(lines).toContain(
        "CLOSED_ADDRESS_SECRET is not set (deployment plan §2: before friends)",
      );
    } finally {
      restore();
    }
  });

  it("leaves out a missing value that is optional, owner-only or for Strava", () => {
    const restore = [
      withValue("GOOGLE_CLIENT_ID", undefined),
      withValue("GARMIN_API_KEY", undefined),
      withValue("STRAVA_CLIENT_ID", undefined),
    ];
    try {
      const lines: string[] = [];

      checkDeploymentConfig(lines);

      expect(lines.join("\n")).not.toMatch(
        /GOOGLE_CLIENT_ID|GARMIN_API_KEY|STRAVA_CLIENT_ID/u,
      );
    } finally {
      for (const undo of restore) undo();
    }
  });

  it("never names SENTRY_DSN, which is how its lines would travel", () => {
    const restore = withValue("SENTRY_DSN", undefined);
    try {
      const lines: string[] = [];

      checkDeploymentConfig(lines);

      expect(lines.join("\n")).not.toContain("SENTRY_DSN");
    } finally {
      restore();
    }
  });

  it("names nothing for a set value", () => {
    const restore = withValue("TAKEDOWN_SECRET", "set-here");
    try {
      const lines: string[] = [];

      checkDeploymentConfig(lines);

      expect(lines.join("\n")).not.toContain("TAKEDOWN_SECRET");
    } finally {
      restore();
    }
  });

  it("reports by level exactly the four the owner chose", () => {
    const named = deploymentConfig
      .filter((value) => isNamedByDigest(value))
      .map((value) => value.need);

    expect(new Set(named)).toStrictEqual(
      new Set(["yes", "strongly", "before friends", "before public"]),
    );
  });
});
