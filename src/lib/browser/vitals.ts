/**
 * The speed reporter: what the browser measures and how it reaches
 * `POST /api/vitals`. `web-vitals` measures the hard load; the router
 * measures `nav`, a client-side navigation, which `web-vitals` cannot see.
 *
 * **Grouped by route id, never by URL.** A hard-load metric belongs to the
 * screen the page loaded on, even when it is reported later; a `nav` to the
 * screen it landed on.
 *
 * **Sent on hide**, with `sendBeacon`, which survives the page going away.
 * `web-vitals` finalises LCP, CLS and INP then too: its listeners are window
 * capture listeners, so they run before this file's, on the document.
 *
 * **Each metric is sent once.** `web-vitals` reports CLS and INP again on a
 * later hide if they grew; sending that would count one page twice and skew
 * every percentile. Dropping it understates only the page that kept
 * shifting.
 */
import type { MetricWithAttribution } from "web-vitals/attribution";

import {
  MAX_METRICS_PER_BEACON,
  VITAL_METRICS,
  vitalsPath,
  vitalMetricSchema,
  vitalsPayloadSchema,
  type VitalsPayload,
} from "../contracts/vitals";

type BeaconMetric = VitalsPayload["metrics"][number];
type NavigationType = VitalsPayload["navigationType"];

export interface VitalsRouter {
  subscribe(
    event: "onBeforeNavigate",
    listener: (event: { readonly hrefChanged: boolean }) => void,
  ): () => void;
  subscribe(event: "onRendered", listener: () => void): () => void;
  readonly state: {
    readonly matches: readonly { readonly routeId: string }[];
  };
}

export interface VitalsReporterDeps {
  /**
   * Registers a report callback with every `web-vitals` metric.
   */
  readonly observe: (report: (metric: MetricWithAttribution) => void) => void;
  readonly send: (body: string) => void;
  /**
   * Calls `flush` whenever the page is hidden; returns the unsubscribe.
   */
  readonly onHidden: (flush: () => void) => () => void;
  readonly isWide: () => boolean;
  /**
   * A monotonic clock, in milliseconds.
   */
  readonly now: () => number;
}

/**
 * From `BREAKPOINT.wide` up the layout is the desktop one: `--breakpoint-wide`
 * in `src/styles.css`, which a test pins this to. Below it is `narrow`.
 */
export const WIDE_MEDIA_QUERY = "(min-width: 720px)";

/**
 * `web-vitals`, loaded on first use, with `report` registered on all five
 * metrics. A dynamic import keeps the library out of the entry chunk every
 * visitor waits on (`scripts/check-bundle.ts`' budget), and costs no
 * measurement: its observers read the browser's buffered entries, so
 * starting after hydration still sees the load. A chunk that will not load
 * costs only this page's sample (law 5).
 */
async function observeOnLoad(
  report: (metric: MetricWithAttribution) => void,
): Promise<void> {
  try {
    const { onLCP, onINP, onCLS, onFCP, onTTFB } =
      await import("web-vitals/attribution");
    for (const on of [onLCP, onINP, onCLS, onFCP, onTTFB]) on(report);
  } catch {
    // Measuring is secondary: the page goes unmeasured, nothing more.
  }
}

export function browserVitalsDeps(): VitalsReporterDeps {
  return {
    observe: (report) => {
      void observeOnLoad(report);
    },
    send: (body) => {
      navigator.sendBeacon(vitalsPath(), body);
    },
    onHidden: (flush) => {
      const listener = (): void => {
        if (document.visibilityState === "hidden") flush();
      };
      document.addEventListener("visibilitychange", listener);
      return () => {
        document.removeEventListener("visibilitychange", listener);
      };
    },
    isWide: () => matchMedia(WIDE_MEDIA_QUERY).matches,
    now: () => performance.now(),
  };
}

/**
 * The metric's sub-parts, in `VITAL_METRICS`' order. Unparsed:
 * `beaconMetricOf` checks them.
 */
function partsOf(metric: MetricWithAttribution): unknown[] {
  const attribution = new Map<string, unknown>(
    Object.entries(metric.attribution),
  );
  const names: readonly string[] = VITAL_METRICS[metric.name].parts;
  return names.map((name) => attribution.get(name));
}

function navigationTypeOf(metric: MetricWithAttribution): NavigationType {
  return metric.navigationType === "soft-navigation"
    ? "soft"
    : metric.navigationType;
}

/**
 * `route` is `undefined` for a hard-load metric on a page that loaded on no
 * route, which `beaconsOf`' parse drops.
 */
interface Pending {
  readonly route: string | undefined;
  readonly navigationType: NavigationType;
  readonly metric: BeaconMetric;
}

interface Group {
  readonly route: string | undefined;
  readonly navigationType: NavigationType;
  readonly metrics: readonly BeaconMetric[];
}

function routeIdOf(router: VitalsRouter): string | undefined {
  return router.state.matches.at(-1)?.routeId;
}

/**
 * The pending metrics as beacons, parsed by the endpoint's own schema, so a
 * route id of the wrong shape is never sent.
 */
function beaconsOf(
  pending: Iterable<Pending>,
  device: VitalsPayload["device"],
): VitalsPayload[] {
  const groups = new Map<string, Group>();
  for (const { route, navigationType, metric } of pending) {
    const key = `${navigationType} ${String(route)}`;
    const group = groups.get(key) ?? { route, navigationType, metrics: [] };
    groups.set(key, { ...group, metrics: [...group.metrics, metric] });
  }
  // One schema for every beacon of the flush (design 373).
  const payload = vitalsPayloadSchema();
  const beacons: VitalsPayload[] = [];
  for (const { route, navigationType, metrics } of groups.values()) {
    const rest = [...metrics];
    while (rest.length > 0) {
      const parsed = payload.safeParse({
        route,
        navigationType,
        device,
        metrics: rest.splice(0, MAX_METRICS_PER_BEACON),
      });
      if (parsed.success) beacons.push(parsed.data);
    }
  }
  return beacons;
}

/**
 * The metric as the endpoint will parse it, or `undefined` for one it
 * would refuse (a value out of range), which is dropped alone rather than
 * sinking its beacon.
 */
function beaconMetricOf(metric: unknown): BeaconMetric | undefined {
  return vitalMetricSchema().safeParse(metric).data;
}

/**
 * Starts measuring. Returns the stop, which unsubscribes from the router
 * and the page and makes `web-vitals`' callbacks inert: those cannot be
 * unregistered, so a reporter started twice (React's strict mode does)
 * would otherwise report everything twice.
 */
export function startVitalsReporter(
  router: VitalsRouter,
  deps: VitalsReporterDeps = browserVitalsDeps(),
): () => void {
  const landing = routeIdOf(router);
  let isStopped = false;
  // The navigation in flight, which the next render with a route finishes.
  let finishNavigation: ((route: string) => void) | undefined;

  // `web-vitals`' metrics by their id, so a re-report replaces the last; a
  // navigation is measured once, so it is keyed by a symbol of its own.
  const pending = new Map<string | symbol, Pending>();
  const sent = new Set<string | symbol>();

  deps.observe((metric) => {
    if (isStopped || sent.has(metric.id)) return;
    const beaconMetric = beaconMetricOf({
      name: metric.name,
      value: metric.value,
      parts: partsOf(metric),
    });
    if (beaconMetric === undefined) return;
    pending.set(metric.id, {
      route: landing,
      navigationType: navigationTypeOf(metric),
      metric: beaconMetric,
    });
  });

  const unsubscribeStart = router.subscribe("onBeforeNavigate", (event) => {
    // Same address is the router reloading the screen it is on (an
    // `invalidate` after a save), which is not a navigation.
    if (!event.hrefChanged) return;
    const navigationStart = deps.now();
    finishNavigation = (route) => {
      const metric = beaconMetricOf({
        name: "nav",
        value: deps.now() - navigationStart,
        parts: [],
      });
      if (metric !== undefined) {
        pending.set(Symbol("nav"), { route, navigationType: "soft", metric });
      }
    };
  });
  const unsubscribeRendered = router.subscribe("onRendered", () => {
    const route = routeIdOf(router);
    if (route === undefined) return;
    finishNavigation?.(route);
    finishNavigation = undefined;
  });

  const unsubscribeHidden = deps.onHidden(() => {
    const device = deps.isWide() ? "wide" : "narrow";
    for (const beacon of beaconsOf(pending.values(), device)) {
      deps.send(JSON.stringify(beacon));
    }
    for (const id of pending.keys()) sent.add(id);
    pending.clear();
  });

  return () => {
    isStopped = true;
    unsubscribeStart();
    unsubscribeRendered();
    unsubscribeHidden();
  };
}
