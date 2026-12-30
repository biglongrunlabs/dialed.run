import { Link } from "@tanstack/react-router";
import type { LinkProps } from "@tanstack/react-router";
import { useId } from "react";
import type { JSX, ReactNode } from "react";
import type { z } from "zod";

import { audienceWord, thermalScale } from "../../../lib/contracts";
import {
  thermalOffset,
  thermalOffsetLabel,
} from "../../../lib/contracts/temperature";
import type { TempUnit } from "../../../lib/contracts";
import { thermalOffsetSaid, unitNames } from "../../../lib/contracts/measures";
import {
  AUDIENCE_LABELS,
  ChoiceList,
  dotted,
  FormErrorSummary,
  FormFailureBand,
  Icon,
  Mono,
  PICKED_AUDIENCES,
  SlowLabel,
  Spoken,
  SubmitButton,
  useFormSubmit,
  useTappedSlow,
} from "../../../ui";
import { useLoadedState } from "../../../ui/loaded-state";
import {
  PUBLIC_DEFAULT_NEEDS_PROFILE,
  sharingInput,
  unitsInput,
} from "../inputs";
import type { SharingChoice, UnitsChoice } from "../inputs";
import type { CurrentSettings } from "../profile";
import { SavedSwitchRow, SwitchStatus } from "./saved-switch";
import { UNIT_LABELS, UnitFields } from "./UnitFields";

/**
 * Settings: an index of rows, each opening a page of its own. **A
 * setting's row says its current value**, so the list can be read without
 * opening anything, and **a row with nowhere to go is absent**.
 */

/**
 * U1's Privacy row states both of its settings: "New runs shared ·
 * Counted in totals", said with a comma for its dot.
 */
export function privacyRowValue(
  current: Pick<CurrentSettings, "defaultAudience" | "countInTotals">,
): { shown: string; said: string } {
  const share = audienceWord[current.defaultAudience];
  const totals = current.countInTotals
    ? "Counted in totals"
    : "Not counted in totals";
  return dotted(`New runs ${share}`, totals);
}

/**
 * One tap-through row: the setting, what it is now, and how it ends. A
 * row that goes somewhere ends in a chevron; one that changes something
 * ends in a verb and no chevron.
 *
 * A slow sub-page keeps this screen up and breathes brackets on the
 * row's label.
 */
function SettingsRow({
  to,
  params,
  label,
  value,
  verb,
  tag,
}: Readonly<{
  to: NonNullable<LinkProps["to"]>;
  /**
   * The sub-page a `$section` row opens; `{}` for a row whose route has no
   * params. Always passed, so no row can leave it `undefined` by accident.
   */
  params: NonNullable<LinkProps["params"]>;
  label: string;
  value: ReactNode;
  /**
  An Account row's verb ("Change"), which ends it in place of the chevron.
  */
  verb?: string | undefined;
  /**
  A tag before the chevron: Privacy's REVIEW.
  */
  tag?: string | undefined;
}>): JSX.Element {
  const { isWaiting, onClick } = useTappedSlow();
  return (
    <li>
      <Link
        to={to}
        params={params}
        onClick={onClick}
        data-part="settings-row"
        data-state={isWaiting ? "navigating" : undefined}
        className="target flex items-center justify-between gap-3 border-b border-hairline py-3 text-ink no-underline"
      >
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-body font-semibold">
            <SlowLabel label={label} isWaiting={isWaiting} />
          </span>
          <span className="text-small text-muted">{value}</span>
        </span>
        <RowEnd verb={verb} tag={tag} />
      </Link>
    </li>
  );
}

function RowEnd({
  verb,
  tag,
}: Readonly<{
  verb: string | undefined;
  tag: string | undefined;
}>): JSX.Element {
  if (verb !== undefined) {
    return (
      <span className="shrink-0 text-body font-bold text-cold-text">
        {verb}
      </span>
    );
  }
  return (
    <span className="flex shrink-0 items-center gap-2">
      {tag === undefined ? undefined : (
        <Mono step="xs" className="font-semibold text-cold-text">
          {tag}
        </Mono>
      )}
      {/* Drawn, not said: the link is already the way in. */}
      <Icon name="forward" size={16} className="text-muted" />
    </span>
  );
}

export function GroupSection({
  title,
  className,
  children,
}: Readonly<{
  title: string;
  className: string;
  children: ReactNode;
}>): JSX.Element {
  return (
    <section className={className}>
      <h2 className="m-0 text-muted">
        <Mono step="xs">{title}</Mono>
      </h2>
      {children}
    </section>
  );
}

function SettingsGroup({
  title,
  children,
}: Readonly<{ title: string; children: ReactNode }>): JSX.Element {
  return (
    <GroupSection title={title} className="flex flex-col gap-1">
      <ul role="list" className="m-0 flex list-none flex-col p-0">
        {children}
      </ul>
    </GroupSection>
  );
}

function connectionsRowValue(isStravaConnected: boolean): ReactNode {
  return isStravaConnected ? (
    <Spoken {...dotted("Strava", "connected")} />
  ) : (
    "Not connected"
  );
}

interface SettingsIndexProps {
  current: CurrentSettings;
  /**
   * Whether Privacy has changed since the runner last opened it: its
   * row's REVIEW tag.
   */
  isPrivacyReviewDue: boolean;
  /**
  The runner's handle, or nothing for an account that has not reached O0.
  */
  username: string | undefined;
  blockedCount: number;
  runReminderEmail: boolean;
  isStravaConnected: boolean;
  /**
   * DISPLAY's Theme row (R48·133), the route's to wire: it saves through
   * a server function, which a component may not import.
   */
  display: ReactNode;
  /**
  The foot's Sign out row, the route's to wire (it needs the router).
  */
  signOut: ReactNode;
}

export function SettingsIndex(
  props: Readonly<SettingsIndexProps>,
): JSX.Element {
  const {
    current,
    username,
    blockedCount,
    runReminderEmail,
    isStravaConnected,
    display,
    signOut,
    isPrivacyReviewDue,
  } = props;
  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup title="You">
        <SettingsRow
          to="/account/$section"
          params={{ section: "sign-in" }}
          label="Account"
          value={
            username === undefined ? (
              "Email, password"
            ) : (
              <Spoken {...dotted(`@${username}`, "email, password")} />
            )
          }
        />

        <CalibrationRow
          thermalLevel={current.thermalLevel}
          tempUnit={current.tempUnit}
        />
        <SettingsRow
          to="/onboarding/settings/$section"
          params={{ section: "units" }}
          label="Units"
          value={`${unitNames().temp[current.tempUnit]}, ${unitNames().distance[current.distanceUnit]}`}
        />
      </SettingsGroup>
      <SettingsGroup title="Who sees what">
        <SettingsRow
          to="/onboarding/settings/$section"
          params={{ section: "sharing" }}
          label="Privacy"
          value={<Spoken {...privacyRowValue(current)} />}
          tag={isPrivacyReviewDue ? "Review" : undefined}
        />
        <SettingsRow
          to="/safety/blocked"
          params={{}}
          label="Blocked runners"
          value={`${String(blockedCount)} blocked`}
        />
        <SettingsRow
          to="/account/$section"
          params={{ section: "notifications" }}
          label="Notifications"
          value={
            runReminderEmail
              ? "Run reminders by email"
              : "Run reminders in the app only"
          }
        />
      </SettingsGroup>
      {/* A control, not a row that opens a page, so no list around it. */}
      <GroupSection title="Display" className="flex flex-col gap-1">
        <div data-part="display-rule" className="border-t border-hairline pt-3">
          {display}
        </div>
      </GroupSection>
      <SettingsGroup title="Data">
        <SettingsRow
          to="/runs/strava"
          params={{}}
          label="Connections"
          value={connectionsRowValue(isStravaConnected)}
        />
      </SettingsGroup>
      {/* The legal texts, in the footer's order. Each links even while its
          page answers X1 (D-81). */}
      <SettingsGroup title="About">
        <SettingsRow
          to="/privacy"
          params={{}}
          label="Privacy policy"
          value="What we keep, and who sees it"
        />
        <SettingsRow
          to="/terms"
          params={{}}
          label="Terms"
          value="The rules for using dialed.run"
        />
        <SettingsRow
          to="/copyright"
          params={{}}
          label="Copyright"
          value="Report something of yours posted here"
        />
        <SettingsRow
          to="/open-source"
          params={{}}
          label="Open source"
          value="What dialed.run is built on"
        />
      </SettingsGroup>
      <ul role="list" className="m-0 list-none border-t border-hairline p-0">
        <li>{signOut}</li>
      </ul>
    </div>
  );
}

/**
 * How you run opens as a settings page, never onboarding's O1 step.
 */
const CALIBRATION_SECTION = { section: "calibration" } as const;

function CalibrationRow({
  thermalLevel,
  tempUnit,
}: Readonly<{
  thermalLevel: number | undefined;
  tempUnit: TempUnit;
}>): JSX.Element {
  const answer = thermalScale.find((entry) => entry.value === thermalLevel);
  if (answer === undefined) {
    return (
      <SettingsRow
        to="/onboarding/settings/$section"
        params={CALIBRATION_SECTION}
        label="How you run"
        value="Not answered"
      />
    );
  }
  return (
    <SettingsRow
      to="/onboarding/settings/$section"
      params={CALIBRATION_SECTION}
      label="How you run"
      value={
        <>
          Currently {answer.short},{" "}
          <OffsetWords level={answer.value} unit={tempUnit} />
        </>
      }
    />
  );
}

/**
 * The answer's offset, drawn "+8° offset" and said "plus 8 degrees
 * offset"; for 0° "no offset" alone, never "no offset offset".
 */
function OffsetWords({
  level,
  unit,
}: Readonly<{ level: number; unit: TempUnit }>): JSX.Element {
  const said = thermalOffsetSaid(level, unit);
  return (
    <>
      <span aria-hidden="true">
        <Mono>{thermalOffsetLabel(level, unit)}</Mono> offset
      </span>
      <span className="sr-only">
        {thermalOffset(level, unit) === 0 ? said : `${said} offset`}
      </span>
    </>
  );
}

interface SectionFields<TValue> {
  value: TValue;
  onChange: (value: TValue) => void;
  form: Pick<ReturnType<typeof useFormSubmit>, "field" | "fieldErrors">;
}

/**
 * One sub-page's small form — round 22, item 20's *"each sub-page is its
 * own small form with its own Save"*: its own state, seeded from what is
 * saved, the contract's status, summary and band, and one Save. What it
 * holds is the caller's, as a render function over `SectionFields`.
 */
function SectionForm<TSchema extends z.ZodType>({
  schema,
  initial,
  save,
  successMessage,
  labels,
  onStatus,
  children,
}: Readonly<{
  schema: TSchema;
  initial: z.output<TSchema>;
  save: (input: { data: z.output<TSchema> }) => Promise<unknown>;
  successMessage: string;
  labels: Record<string, string>;
  /**
  The screen's one status region, when the page holds it rather than the
  form: Privacy's, shared with its switches (rule 08).
  */
  onStatus?: ((status: string) => void) | undefined;
  children: (fields: SectionFields<z.output<TSchema>>) => ReactNode;
}>): JSX.Element {
  const [value, setValue] = useLoadedState(initial);
  const form = useFormSubmit({
    carry: "settings",
    schema,
    action: (values) => save({ data: values }),
    successMessage,
    labels,
  });

  return (
    <form
      method="post"
      ref={form.formRef}
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit(value);
      }}
    >
      <SubPageHead form={form} onStatus={onStatus} />
      {children({ value, onChange: setValue, form })}
      <SaveFoot form={form} />
    </form>
  );
}

function UnitsFields({
  value,
  onChange,
  form,
}: Readonly<SectionFields<UnitsChoice>>): JSX.Element {
  return (
    <UnitFields
      tempUnit={value.tempUnit}
      distanceUnit={value.distanceUnit}
      onTempUnit={(tempUnit) => {
        onChange({ ...value, tempUnit });
      }}
      onDistanceUnit={(distanceUnit) => {
        onChange({ ...value, distanceUnit });
      }}
      field={form.field}
      errors={form.fieldErrors}
    />
  );
}

export function UnitsForm({
  current,
  saveUnits,
}: Readonly<{
  current: CurrentSettings;
  saveUnits: (input: { data: UnitsChoice }) => Promise<unknown>;
}>): JSX.Element {
  const initial = {
    tempUnit: current.tempUnit,
    distanceUnit: current.distanceUnit,
  };
  return (
    <SectionForm
      schema={unitsInput}
      initial={initial}
      save={saveUnits}
      successMessage="Units saved."
      labels={UNIT_LABELS}
    >
      {UnitsFields}
    </SectionForm>
  );
}

/**
 * NEW RUNS' legend, and on Privacy also the group's kicker, so the form's
 * own legend is not drawn a second time.
 */
export const SHARE_DEFAULT_LEGEND = "Who sees new runs";

/**
 * While the profile is off, NEW RUNS has no PUBLIC row (D-151: `world`
 * can be a default only once the profile is public), and this line takes
 * its place.
 */
export const NO_PUBLIC_DEFAULT_LINE = `${PUBLIC_DEFAULT_NEEDS_PROFILE} You can still make any one run public.`;

const NOT_PUBLIC_AUDIENCES = PICKED_AUDIENCES.filter(
  (audience) => audience !== "world",
);

function SharingFields({
  value,
  onChange,
  form,
  isProfilePublic,
}: Readonly<
  SectionFields<SharingChoice> & { isProfilePublic: boolean }
>): JSX.Element {
  return (
    <div className="flex flex-col gap-2">
      <ChoiceList
        name="defaultAudience"
        legend={SHARE_DEFAULT_LEGEND}
        isLegendHeading
        options={isProfilePublic ? PICKED_AUDIENCES : NOT_PUBLIC_AUDIENCES}
        optionLabels={AUDIENCE_LABELS}
        optionStep="sm"
        value={value.defaultAudience}
        field={form.field}
        error={form.fieldErrors.defaultAudience}
        onChange={(defaultAudience) => {
          onChange({ defaultAudience });
        }}
      />
      {isProfilePublic ? undefined : (
        <p className="m-0 text-small text-muted">{NO_PUBLIC_DEFAULT_LINE}</p>
      )}
    </div>
  );
}

export function SharingForm({
  current,
  saveSharing,
  onStatus,
}: Readonly<{
  current: Pick<CurrentSettings, "defaultAudience" | "publicProfile">;
  saveSharing: (input: { data: SharingChoice }) => Promise<unknown>;
  onStatus?: ((status: string) => void) | undefined;
}>): JSX.Element {
  return (
    <SectionForm
      schema={sharingInput}
      initial={{ defaultAudience: current.defaultAudience }}
      save={saveSharing}
      successMessage="Privacy saved."
      onStatus={onStatus}
      // No summary labels: labels name rows in the error summary, which
      // appears only for two or more failing fields, and this form has
      // one. The field carries its own label. Add one here with a second
      // field.
      labels={{}}
    >
      {(fields) => (
        <SharingFields {...fields} isProfilePublic={current.publicProfile} />
      )}
    </SectionForm>
  );
}

function SubPageHead({
  form,
  onStatus,
}: Readonly<{
  form: Pick<
    ReturnType<typeof useFormSubmit>,
    "status" | "summaryRows" | "focusField" | "summaryRef"
  >;
  onStatus: ((status: string) => void) | undefined;
}>): JSX.Element {
  return (
    <>
      <SwitchStatus status={form.status} onAnnounce={onStatus} />
      <FormErrorSummary
        rows={form.summaryRows}
        onFocusField={form.focusField}
        summaryRef={form.summaryRef}
      />
    </>
  );
}

function SaveFoot({
  form,
}: Readonly<{
  form: Pick<
    ReturnType<typeof useFormSubmit>,
    "failure" | "retry" | "retryRef" | "pending"
  >;
}>): JSX.Element {
  return (
    <>
      <FormFailureBand
        failure={form.failure}
        onRetry={form.retry}
        retryRef={form.retryRef}
      />
      <SubmitButton
        label="Save"
        pendingLabel="Saving"
        pending={form.pending}
        tone="ink"
      />
    </>
  );
}

/**
 * One kind of notification: what it is, when it comes, and how it reaches
 * you by email. No push column: PWA push is out of scope (D-44).
 */
function NotificationKind({
  title,
  when,
  whenId,
  children,
}: Readonly<{
  title: string;
  when: string;
  /**
  The `when` line's id, for a switch it describes.
  */
  whenId?: string | undefined;
  children: ReactNode;
}>): JSX.Element {
  return (
    <section className="flex flex-col gap-2 border-b border-hairline pb-4">
      <h2 className="m-0 text-body font-semibold">{title}</h2>
      <p id={whenId} className="m-0 text-small text-quiet">
        {when}
      </p>
      {children}
    </section>
  );
}

/**
A kind whose email is not a switch: "IN THE APP ONLY", "ALWAYS SENT".
*/
function FixedEmail({ text }: Readonly<{ text: string }>): JSX.Element {
  return (
    <p className="m-0 flex items-center justify-between gap-3 text-body">
      Email
      <Mono step="xs" className="text-quiet">
        {text}
      </Mono>
    </p>
  );
}

/**
 * Settings › Notifications (ACC-11): only the Strava run reminder's email
 * is a choice; Useful stays in the app, and account and security email
 * always comes. The reminder saves as it changes, so it is a switch with
 * no Save (D-185).
 */
export function NotificationSettings({
  current,
  save,
  onStale,
  changeEmail,
}: Readonly<{
  current: { email: string; runReminder: boolean; runReminderRevision: number };
  /**
   * Saves the switch, held to the revision the page holds (design 321,
   * #1403), and answers the new one.
   */
  save: (input: {
    data: { runReminder: boolean; seenRevision: number };
  }) => Promise<{ revision: number }>;
  /**
  Re-reads the page after a press the switch had moved on from.
  */
  onStale?: (() => void) | undefined;
  /**
  The "Change email" link, the route's to wire.
  */
  changeEmail: ReactNode;
}>): JSX.Element {
  const whenId = useId();
  return (
    <div className="flex flex-col gap-4">
      <NotificationKind
        title="Run reminders"
        when="When a run lands on Strava. Only while Strava is connected."
        whenId={whenId}
      >
        <SavedSwitchRow
          name="runReminder"
          label="Email"
          initial={current.runReminder}
          initialRevision={current.runReminderRevision}
          describedBy={whenId}
          save={(runReminder, seenRevision) =>
            save({ data: { runReminder, seenRevision } })
          }
          onStale={onStale}
        />
      </NotificationKind>
      <NotificationKind
        title="Useful on your runs"
        when="When a runner finds your run useful."
      >
        <FixedEmail text="In the app only" />
      </NotificationKind>
      <NotificationKind
        title="Account and security"
        when="Confirming your email, resetting your password, and changes to your account."
      >
        <FixedEmail text="Always sent" />
      </NotificationKind>
      <p className="m-0 text-small text-quiet">
        Emails go to <strong>{current.email}</strong>. {changeEmail}
      </p>
    </div>
  );
}

/**
 * U1 · Account. A row with nowhere to go is absent: an account made with
 * Google has no password to change.
 */
export function AccountIndex({
  account,
  username,
  confirmBand,
  liveTokens,
  signOutEverywhere,
  dataExport,
  deletion,
}: Readonly<{
  account: { email: string; isVerified: boolean; hasPassword: boolean };
  username: string | undefined;
  /**
   * The runner's read tokens that still work: expired and revoked ones
   * are not counted.
   */
  liveTokens: number;
  /**
   * The confirm-your-email band, which draws nothing once the address is
   * confirmed (the route's to wire).
   */
  confirmBand: ReactNode;
  signOutEverywhere: ReactNode;
  /**
  "Export your data" (ACC-10; account's `ExportRow`, the route's to wire).
  */
  dataExport: ReactNode;
  /**
  U1's last row, Delete account, and its sheet (ACC-9; the route's to wire).
  */
  deletion: ReactNode;
}>): JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      {confirmBand}
      <SettingsGroup title="Log-in">
        <SettingsRow
          to="/account/$section"
          params={{ section: "email" }}
          label="Email"
          value={
            account.isVerified ? (
              account.email
            ) : (
              <Spoken {...dotted(account.email, "not confirmed yet")} />
            )
          }
          verb="Change"
        />
        <SettingsRow
          to="/account/username"
          params={{}}
          label="Username"
          value={username === undefined ? "Not picked" : `@${username}`}
          verb="Change"
        />
        {account.hasPassword ? (
          <SettingsRow
            to="/account/$section"
            params={{ section: "password" }}
            label="Password"
            value="Set"
            verb="Change"
          />
        ) : undefined}
        <SettingsRow
          to="/account/$section"
          params={{ section: "tokens" }}
          label="API tokens"
          value={
            liveTokens === 0 ? (
              "None"
            ) : (
              <Mono step="xs">{`${String(liveTokens)} live`}</Mono>
            )
          }
        />
        {/* R55·182.2: Sign out everywhere is the last LOG-IN row,
            "Every device". */}
        <li>{signOutEverywhere}</li>
      </SettingsGroup>
      <SettingsGroup title="Your data">{dataExport}</SettingsGroup>
      {deletion}
    </div>
  );
}
