import { Link } from "@tanstack/react-router";
import { useState } from "react";

import {
  ACTION_HOVER_CLASS,
  ACTION_PILL_UNTIL_WIDE,
  COLUMN,
  BracketHeadline,
  Bracketed,
  FormStatus,
  Icon,
  ListSection,
  Mono,
  PhoneBell,
  Spoken,
  VerdictMark,
  WeatherAttribution,
} from "../../../../ui";
import type { VerdictKind } from "../../../../ui";
import type { Units } from "../../../../lib/contracts";
import { FlushBand } from "./FlushBand";
import type { ConfirmBand } from "./FlushBand";
import {
  formatTemp,
  precipWord,
  precipClassOf,
} from "../../../../lib/contracts/temperature";
import { bandVerdict } from "../../consensus/coverage";
import { counted } from "../../../../lib/counted";
import type { ownProfile } from "../profiles";
import { Avatar } from "./Avatar";
import { Handle } from "./Handle";
import { RunRow, Separator } from "./RunRow";

type Profile = Awaited<ReturnType<typeof ownProfile>>;

/**
 * How a band reads in words (design §AB3), so the verdict is not carried by
 * colour alone. Under- and over-dressed, not "cold" and "warm": the band
 * already says the temperature, and this says what the runner did about it.
 */
const VERDICT_WORD: Readonly<Record<VerdictKind, string>> = {
  cold: "Under-dressed",
  dialed: "Dialed",
  warm: "Over-dressed",
};

/**
 * Your own profile — screen G, drawn with only what v1 stores (round 22,
 * "G New account").
 *
 * - **Counts show as zeros** — runs, following, followers. Hiding them
 *   makes a new profile look broken, not new.
 * - **A new G gets one next step**: `[ NO RUNS YET ]`, a line, and Log a
 *   run. No badges, no "complete your profile" meter.
 * - **Everything else appears as it gains data**: the band record, the
 *   most-worn pieces and the recent entries are absent until there is
 *   something in them — none is drawn empty.
 * - The line under the name is the city, when O1 got one, and nothing
 *   otherwise.
 * - **Round 26 #11's nag sits on top** while the address is unconfirmed:
 *   `confirmBand` is `account`'s band, composed by the route, and draws
 *   nothing once the address is confirmed.
 */
export function OwnProfile({
  profile,
  confirmBand,
}: Readonly<{ profile: Profile; confirmBand: ConfirmBand | undefined }>) {
  // The screen's one status region: only the band's Resend has anything
  // to say on You.
  const [status, setStatus] = useState("");
  return (
    <div className={`${COLUMN} flex flex-col gap-6 px-5 pt-6 wide:px-0`}>
      <FlushBand>{confirmBand?.(setStatus)}</FlushBand>
      <FormStatus>{status}</FormStatus>
      <div data-part="header" className="flex flex-col gap-3">
        <div className="flex items-center gap-4">
          <Avatar name={profile.username ?? "You"} size="large" />
          {/* `min-w-0` and `wrap-anywhere`: at 320 (reflow) a long handle
              breaks rather than push Settings and the bell off the row,
              as another runner's does. */}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h1 className="m-0 text-heading wrap-anywhere">
              {profile.username === undefined ? (
                "You"
              ) : (
                <Handle username={profile.username} />
              )}
            </h1>
            {profile.cityLabel === undefined ? undefined : (
              <Mono className="text-muted">{profile.cityLabel}</Mono>
            )}
          </div>
          <SettingsButton />
          <PhoneBell />
        </div>
        {/* R55·209b, d: in ink, one for one ("1 RUN"), as 209f draws
            them, each "·" bound to the count after it and drawn, not
            said, as a run row's is (#1126). */}
        <p data-part="counts" className="m-0 text-ink">
          <Mono>
            {counted(profile.runCount, "Run", "Runs")}
            <Separator />
            {counted(profile.followingCount, "Following", "Following")}
            <Separator />
            {counted(profile.followerCount, "Follower", "Followers")}
          </Mono>
        </p>
      </div>

      <ProfileBody profile={profile} />
    </div>
  );
}

/**
 * Below the header: day one, R55·209f's one next step while there are
 * runs and no kit on any, or the sections that have something in them.
 */
function ProfileBody({ profile }: Readonly<{ profile: Profile }>) {
  if (profile.runCount === 0) return <DayOne />;
  if (profile.nextStep !== undefined) {
    return <NextStep step={profile.nextStep} units={profile.units} />;
  }
  return (
    <>
      <ListSection
        title="Your verdicts by temperature"
        items={profile.coverage}
      >
        {(band) => (
          <li
            key={band.bandFloorC}
            className="flex items-center gap-3 text-body"
          >
            <Bracketed className="w-24 shrink-0 text-muted">
              {/* "41–50°" drawn, "41 to 50 degrees" said (round 53 ·
                  162.3). */}
              <Spoken shown={band.label} said={band.said} />
            </Bracketed>
            <VerdictMark kind={bandVerdict(band)} />
            {/* R55·209a, e: the word bold, and the count beside it rather
                than at the row's far end. */}
            <span className="font-semibold">
              {VERDICT_WORD[bandVerdict(band)]}
            </span>
            <Mono className="text-muted">
              {counted(band.cold + band.dialed + band.warm, "run", "runs")}
            </Mono>
          </li>
        )}
      </ListSection>
      {/* The bands are feels-like bands, read from the provider's
          observations: derived data, credited beside it (D-144). */}
      {profile.coverage.length > 0 ? <WeatherAttribution /> : undefined}

      <ListSection title="Most worn" items={profile.mostWornItems}>
        {(item) => (
          <li
            key={item.itemId}
            className="flex items-center justify-between gap-3 text-body"
          >
            {/* Brand and model, as D names it (R55·209c). */}
            <span className="min-w-0">{item.name}</span>
            {/* The brackets are drawn, not said: `Bracketed` hides them,
                so the count is read as its words (PR#286-1). */}
            <Bracketed className="shrink-0 text-muted">
              {counted(item.wearCount, "run", "runs")}
            </Bracketed>
          </li>
        )}
      </ListSection>

      <ListSection title="Recent kits" items={profile.recentEntries} isRuled>
        {(entry) => (
          <RunRow key={entry.entryId} run={entry} units={profile.units} />
        )}
      </ListSection>
    </>
  );
}

/**
 * R55·209f: runs but no kit on any of them, so every section would be
 * empty. One next step instead — the last run, and the kit to add to it —
 * then Settings. What the closet would start learning is the run's own
 * weather; with none, the clause goes (owner, 2026-11-14).
 */
function NextStep({
  step,
  units,
}: Readonly<{
  step: NonNullable<Profile["nextStep"]>;
  units: Units;
}>) {
  const learning =
    step.conditions === undefined
      ? "what works"
      : `what works at ${formatTemp(step.conditions.feelsLikeC, units.temp)} and ${precipWord()[precipClassOf(step.conditions.precipMm)]}`;
  return (
    <div
      data-part="next-step"
      className="flex flex-col items-stretch gap-3 border-t border-hairline pt-4"
    >
      {/* Drawn "Next", heard "Next step": alone in a list of headings
          it sounded like a pager's control (#1633 A35, owner
          2026-12-08). */}
      <h2 className="m-0">
        <Mono step="xs" className="text-muted">
          Next<span className="sr-only normal-case"> step</span>
        </Mono>
      </h2>
      {/* One string, so a reader hears one sentence, not three pieces. */}
      <p className="m-0 text-lead">
        {`Your last run has no kit yet. Add what you wore and how it felt to start a record of ${learning}.`}
      </p>
      <Link
        data-part="primary-action"
        to="/feed/attach/$runId"
        params={{ runId: step.runId }}
        className={`target flex min-h-control items-center justify-center rounded-card bg-action font-display text-body text-accent-ink uppercase no-underline ${ACTION_HOVER_CLASS}`}
      >
        Add your kit
      </Link>
      <SettingsLink />
    </div>
  );
}

function DayOne() {
  return (
    <div
      data-part="entries"
      data-state="empty"
      className="flex flex-col items-start gap-3 pt-4"
    >
      <BracketHeadline>No runs yet</BracketHeadline>
      <p className="m-0 text-lead">
        Your runs land here once you log one. Shared runs are what other people
        see.
      </p>
      <Link
        data-part="primary-action"
        to="/runs/new"
        className={`target ${ACTION_PILL_UNTIL_WIDE} no-underline`}
      >
        Log a run
      </Link>
      <SettingsLink />
    </div>
  );
}

/**
 * In every state of G (round 26 #18): Settings is where a runner signs out,
 * so no state may be without it.
 */
function SettingsButton() {
  return (
    <Link
      to="/onboarding/settings"
      aria-label="Settings"
      data-part="settings-button"
      className="target inline-flex size-11 shrink-0 items-center justify-center text-ink no-underline"
    >
      <Icon name="settings" size={20} />
    </Link>
  );
}

/**
 * The inline link to Settings under a next step, on day one and while no run
 * has a kit, beside the header's icon button. The established G has only the
 * icon (round 26 #18).
 */
function SettingsLink() {
  return (
    <Link
      to="/onboarding/settings"
      className="target flex w-full items-center justify-between border-y border-hairline py-3 text-body text-ink no-underline"
    >
      Settings
      <span aria-hidden="true" className="text-muted">
        &rsaquo;
      </span>
    </Link>
  );
}
