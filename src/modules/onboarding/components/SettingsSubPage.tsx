import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { JSX, ReactNode } from "react";

import { FormStatus, Icon, Page } from "../../../ui";
import { PAGE_ONLY } from "../../../ui/tabs";
import type { WritableAudience } from "../../../lib/contracts";
import { newUlid } from "../../../lib/ids";
import type { SharingPress } from "../inputs";
import type { CurrentSettings } from "../profile";
import type { SettingsSection } from "../route-decisions";
import type { PublicProfileState } from "../public-profile";
import { CalibrateForm, type CalibrateFormProps } from "./CalibrateForm";
import { NoHandleYet, type PickUsernameForm } from "./PickUsername";
import {
  DEFAULT_MOVED_LINE,
  PublicProfileSwitches,
} from "./PublicProfileSwitches";
import {
  GroupSection,
  SHARE_DEFAULT_LEGEND,
  SharingForm,
  UnitsForm,
} from "./Settings";
import { SwitchTagScope } from "./saved-switch";
import { TotalsSwitch } from "./TotalsSwitch";

/*
 * Its own file: the index route renders `Settings.tsx` under its own
 * `Page title`, and `one-h1-per-route` follows imports file by file, so
 * this titled `Page` there would count as a second h1.
 */

/**
 * Where a sub-page's back link goes, and what it says: Settings by
 * default, Account from Account's own pages, and the terms prompt from the
 * account page a runner behind on the terms reads.
 */
const BACKS = {
  settings: { link: { to: "/onboarding/settings" }, label: "Settings" },
  terms: { link: { to: "/account/terms" }, label: "Terms" },
  // Account's own pages go back to it, not past it to Settings.
  account: {
    link: { to: "/account/$section", params: { section: "sign-in" } },
    label: "Account",
  },
} as const;

type Back = keyof typeof BACKS;

/**
 * The sub-pages' way back to the index: *"sub-pages keep [the tab bar],
 * with back"*.
 */
export function SettingsBack({
  to = "settings",
}: Readonly<{ to?: Back | undefined }>): JSX.Element {
  const back = BACKS[to];
  return (
    // Never the current page (#1786): the router marks a link current on
    // a prefix match, and every sub-page's path starts with the index's.
    <Link
      {...back.link}
      activeOptions={PAGE_ONLY}
      className="target inline-flex items-center gap-2 self-start text-ink no-underline"
    >
      <Icon name="back" size={20} />
      <span className="text-body">{back.label}</span>
    </Link>
  );
}

/**
 * The frame every settings sub-page wraps its form in: the page shell and
 * the way back. **Not the bell**: `BelledLayout` is `notifications`', and
 * a module reaches another only through its `index.ts`, so each route
 * wraps its own around this.
 */
export function SettingsSubPage({
  title,
  back,
  children,
}: Readonly<{
  title: string;
  back?: Back | undefined;
  children: ReactNode;
}>): JSX.Element {
  return (
    <Page title={title} width="column" back={<SettingsBack to={back} />}>
      {children}
    </Page>
  );
}

const SECTION_TITLES: Readonly<Record<SettingsSection, string>> = {
  units: "Units",
  sharing: "Privacy",
  calibration: "How you run",
};

function SubPageGroup({
  title,
  children,
}: Readonly<{
  title: string;
  children: ReactNode;
}>): JSX.Element {
  return (
    <GroupSection title={title} className="flex flex-col gap-3">
      {children}
    </GroupSection>
  );
}

type SectionPageProps = Readonly<{
  section: SettingsSection;
  current: CurrentSettings;
  /**
  Whether the runner's address is confirmed: the totals switch's lines.
  */
  isVerified: boolean;
  saveUnits: Parameters<typeof UnitsForm>[0]["saveUnits"];
  saveSharing: (input: { data: SharingPress }) => Promise<{ revision: number }>;
  saveCountInTotals: Parameters<typeof TotalsSwitch>[0]["save"];
  savePublicProfile: Parameters<typeof PublicProfileSwitches>[0]["save"];
  /**
   * Re-reads the page after a press its control had moved on from (design
   * 321, #1403), so it shows where it stands and its next press holds it.
   */
  onStale?: (() => void) | undefined;
  /**
  The username form Privacy's sheet holds for a runner with no handle yet.
  */
  pickUsername: PickUsernameForm;
  /**
   * Opening Privacy clears U1's REVIEW tag (R55·230). A stamp nobody
   * waits for: if it fails the tag stays, and the page works the same.
   */
  markPrivacySeen: () => Promise<unknown>;
  /**
   * How you run's form, all but its start, which this page reads from
   * `current`.
   */
  calibrate: Omit<CalibrateFormProps, "start">;
}>;

export function SettingsSectionPage(props: SectionPageProps): JSX.Element {
  const { section, current, saveUnits, calibrate } = props;
  return (
    <PickedSubPage
      section={section}
      titles={SECTION_TITLES}
      pages={{
        units: <UnitsForm current={current} saveUnits={saveUnits} />,
        sharing: <PrivacySections {...props} />,
        calibration: (
          <CalibrateForm
            {...calibrate}
            start={{
              from: "profile",
              units: { temp: current.tempUnit, distance: current.distanceUnit },
              thermalLevel: current.thermalLevel,
              place: current.place,
            }}
          />
        ),
      }}
    />
  );
}

export const SWITCHES_HINT = "These switches save as you flip them.";

/**
 * Privacy's three groups. WHO SEES NEW RUNS is a form with its Save;
 * PUBLIC PROFILE and ANONYMOUS TOTALS save as they switch, so they sit
 * after the form, outside it, and Tab never passes them between its field
 * and its Save.
 *
 * **One status region for the page** (Accessibility Contract rule 08):
 * the form's status and the switches' all go to it, the latest said.
 *
 * **The profile switch reaches into NEW RUNS**, so its saved state lives
 * here: the PUBLIC row shows only while the profile is public, and
 * turning the profile off can move a PUBLIC default to SHARED.
 */
function PrivacySections({
  current,
  isVerified,
  saveSharing,
  saveCountInTotals,
  savePublicProfile,
  pickUsername,
  markPrivacySeen,
  onStale,
}: SectionPageProps): JSX.Element {
  useStampOnOpen(markPrivacySeen);
  const [status, setStatus] = useState("");
  const privacy = usePrivacyState(current);

  return (
    <SwitchTagScope>
      <FormStatus>{status}</FormStatus>
      <SubPageGroup title={SHARE_DEFAULT_LEGEND}>
        <SharingForm
          onStatus={setStatus}
          // Started again from the saved default after a profile switch's
          // save (which can change its rows, or its revision) and after the
          // page is read again (design 321): a pick held from before would
          // otherwise ride on the newer revision. Not after its own save,
          // whose "Privacy saved." the remount would cut off.
          key={privacy.generation}
          current={{
            defaultAudience: privacy.savedDefault,
            publicProfile: privacy.profile.publicProfile,
          }}
          // Not read again after a refusal: that would remount the form
          // and take away the band that says why.
          saveSharing={async ({ data }) => {
            const saved = await saveSharing({
              data: {
                ...data,
                seenRevision: privacy.revisions.defaultAudience,
              },
            });
            privacy.onDefaultSaved(data.defaultAudience, saved.revision);
          }}
        />
      </SubPageGroup>
      <GroupRule />
      <p data-part="switches-hint" className="m-0 text-small text-quiet">
        {SWITCHES_HINT}
      </p>
      <PublicProfileGroup
        initialHandle={current.username}
        pickUsername={pickUsername}
        switches={{
          ...privacy.profile,
          revisions: privacy.revisions,
          notice: privacy.hasMoved ? DEFAULT_MOVED_LINE : undefined,
          save: savePublicProfile,
          onSaved: privacy.onProfileSaved,
          onStale,
          onAnnounce: setStatus,
        }}
      />
      <GroupRule />
      <SubPageGroup title="Anonymous totals">
        <TotalsSwitch
          initial={current.countInTotals}
          initialRevision={current.revisions.countInTotals}
          isVerified={isVerified}
          save={saveCountInTotals}
          onStale={onStale}
          onAnnounce={setStatus}
        />
      </SubPageGroup>
    </SwitchTagScope>
  );
}

/**
 * Privacy's saved state between saves, with each control's revision, kept
 * from each save's answer. When the page is read again it starts from
 * what was read, so the next press holds the newer revisions.
 */
function usePrivacyState(current: CurrentSettings) {
  const [loaded, setLoaded] = useState(current);
  const [profile, setProfile] = useState(profileOf(current));
  const [savedDefault, setSavedDefault] = useState(current.defaultAudience);
  const [revisions, setRevisions] = useState(groupRevisionsOf(current));
  const [hasMoved, setHasMoved] = useState(false);
  // A fresh token whenever the default can have moved under NEW RUNS'
  // pick: only that it changed matters, so it is not a count.
  const [generation, setGeneration] = useState(newUlid);
  if (current !== loaded) {
    setLoaded(current);
    setGeneration(newUlid());
    setProfile(profileOf(current));
    setSavedDefault(current.defaultAudience);
    setRevisions(groupRevisionsOf(current));
  }
  return {
    profile,
    savedDefault,
    revisions,
    hasMoved,
    generation,
    onProfileSaved: (state: PublicProfileState): void => {
      setGeneration(newUlid());
      setHasMoved(
        savedDefault === "world" && state.defaultAudience !== savedDefault,
      );
      setProfile(profileOf(state));
      setSavedDefault(state.defaultAudience);
      setRevisions(state.revisions);
    },
    onDefaultSaved: (defaultAudience: WritableAudience, revision: number) => {
      setSavedDefault(defaultAudience);
      setRevisions((held) => ({ ...held, defaultAudience: revision }));
    },
  };
}

/**
 * The revisions Privacy holds itself: the profile pair's and the
 * default's. The totals switch holds its own.
 */
function groupRevisionsOf(current: CurrentSettings) {
  const { publicProfile, publicCloset, defaultAudience } = current.revisions;
  return { publicProfile, publicCloset, defaultAudience };
}

function profileOf(
  state: Readonly<{ publicProfile: boolean; publicCloset: boolean }>,
) {
  return {
    publicProfile: state.publicProfile,
    publicCloset: state.publicCloset,
  };
}

/**
 * Stamps Privacy as seen once it opens (R55·230). On opening, not in the
 * loader: a link preloads its page on hover, and a hover is not a visit.
 */
function useStampOnOpen(stamp: () => Promise<unknown>): void {
  useEffect(() => {
    void stampQuietly(stamp);
  }, [stamp]);
}

/**
 * A stamp that fails leaves the tag up and the page as it is (law 5): the
 * next visit stamps it again.
 */
async function stampQuietly(stamp: () => Promise<unknown>): Promise<void> {
  try {
    await stamp();
  } catch {
    // Nothing to tell the runner: Privacy works the same either way.
  }
}

/**
 * PUBLIC PROFILE: with no handle, a line and "Pick a username" and no
 * switch. Once the sheet saves a handle, the switches appear, focused.
 */
function PublicProfileGroup({
  initialHandle,
  pickUsername,
  switches,
}: Readonly<{
  initialHandle: string | undefined;
  pickUsername: PickUsernameForm;
  switches: Omit<
    Parameters<typeof PublicProfileSwitches>[0],
    "handle" | "isJustShown"
  >;
}>): JSX.Element {
  const [handle, setHandle] = useState(initialHandle);
  const [isJustShown, setIsJustShown] = useState(false);
  if (handle === undefined) {
    return (
      <SubPageGroup title="Public profile">
        <NoHandleYet
          pickUsername={pickUsername}
          onClaimed={(username) => {
            setHandle(username);
            setIsJustShown(true);
          }}
        />
      </SubPageGroup>
    );
  }
  return (
    <SubPageGroup title="Public profile">
      <PublicProfileSwitches
        {...switches}
        handle={handle}
        isJustShown={isJustShown}
      />
    </SubPageGroup>
  );
}

function GroupRule(): JSX.Element {
  return <hr className="m-0 border-0 border-t border-hairline-2" />;
}

/**
 * One page of a sectioned settings route. The caller builds every
 * section's form and this shows the one asked for, so a route holds no
 * choice of its own.
 */
export function PickedSubPage<TSection extends string>({
  section,
  titles,
  pages,
  back,
}: Readonly<{
  section: TSection;
  titles: Readonly<Record<TSection, string>>;
  pages: Readonly<Record<TSection, ReactNode>>;
  back?: Back | undefined;
}>): JSX.Element {
  return (
    <SettingsSubPage title={titles[section]} back={back}>
      {pages[section]}
    </SettingsSubPage>
  );
}
