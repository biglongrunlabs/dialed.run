import { redirect } from "@tanstack/react-router";

/**
 * The settings sub-pages, by the path segment that names them. `units` is U1's
 * Units; `sharing` is its Privacy row, which holds the sharing default, the
 * totals switch and the public profile switches; `calibration` is its How you
 * run, O1's question asked again from settings (#1134).
 */
const SETTINGS_SECTIONS = ["units", "sharing", "calibration"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/**
 * The sub-page a path names, or the router's not-found for one that does
 * not exist — so `/onboarding/settings/nope` is X1, not a blank form.
 */
export function settingsSectionOrNotFound(section: string): SettingsSection {
  const known = SETTINGS_SECTIONS.find((candidate) => candidate === section);
  // A real Error carrying the marker the router's `isNotFound()` reads —
  // `runs/not-found.ts`'s idiom, since `only-throw-error` rejects throwing
  // TanStack's plain `notFound()` object.
  if (known === undefined) throw new SettingsSectionNotFound(section);
  return known;
}

class SettingsSectionNotFound extends Error {
  readonly isNotFound = true;

  constructor(section: string) {
    super(`No settings page called "${section}".`);
  }
}

/**
 * The one decision `/` makes about onboarding. Here because a route file
 * imports a module's `functions.ts`, and `@tanstack/react-start` does not
 * resolve in the vitest workers pool, so a branch left in the route could not
 * be tested.
 */
export function startOnboardingIfNeeded(isUnfinished: boolean): void {
  if (isUnfinished) {
    redirect({ to: "/onboarding/calibrate", throw: true });
  }
}
