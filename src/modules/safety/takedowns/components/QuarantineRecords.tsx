import { useState } from "react";
import type { JSX } from "react";

import { monthDayLabel, utc } from "../../../../lib/dates";
import {
  Bracketed,
  FormStatus,
  ListSection,
  Mono,
  TextField,
  useFormSubmit,
  DeskForm,
  RECORD_BAR,
  RECORD_PANEL,
  RecordHead,
  Spoken,
} from "../../../../ui";
import { useFocusWhen } from "../../components/use-focus-when";
import { ncmecReportInput } from "../../inputs";
import type { QuarantineSummary, recordNcmecReport } from "../quarantine";

type RecordReport = (input: {
  data: {
    recordId: string;
    reportId?: string | undefined;
    seenReportedAt: number | null;
    seenReportId: string | null;
  };
}) => ReturnType<typeof recordNcmecReport>;

/**
 * "Sep 10 2026", in UTC: the quarantine's dates sit a year either side of
 * today. Not in `lib/dates.ts`, because an edit there puts all of that
 * file's mutants on the push gate.
 */
function yearDayLabel(epochSeconds: number): string {
  const year = new Date(epochSeconds * 1000).getUTCFullYear();
  return `${monthDayLabel(epochSeconds, utc())} ${String(year)}`;
}

function quarantineCount(shown: number, total: number): string {
  return shown < total ? `${String(shown)} of ${String(total)}` : String(shown);
}

/**
 * Review's quarantine (C12): what is held for NCMEC, those still owed a
 * report first. A recorded report is kept a year from the report (18 U.S.C.
 * §2258A(h)(1)). At zero the section stays and says so, so an operator does
 * not wonder whether the list failed to load.
 */
export function QuarantineRecords({
  records,
  total,
  recordReport,
}: Readonly<{
  records: readonly QuarantineSummary[];
  /**
  How many records there are, of which `records` is the page shown.
  */
  total: number;
  recordReport: RecordReport;
}>): JSX.Element | undefined {
  return (
    <ListSection
      title={`Quarantine · ${quarantineCount(records.length, total)}`}
      said={`Quarantine, ${quarantineCount(records.length, total)}`}
      items={records}
      hasCards
      whenEmpty={
        <p className="m-0 text-small text-quiet">Nothing is in quarantine.</p>
      }
    >
      {(record) => (
        <QuarantineRow
          key={record.id}
          record={record}
          recordReport={recordReport}
        />
      )}
    </ListSection>
  );
}

function QuarantineRow({
  record,
  recordReport,
}: Readonly<{
  record: QuarantineSummary;
  recordReport: RecordReport;
}>): JSX.Element {
  // The row as the last recording left it, so a report shows at once.
  const [held, setHeld] = useState(record);
  const [isGone, setIsGone] = useState(false);
  const [reportId, setReportId] = useState(record.ncmecReportId ?? "");
  // A recording takes the form, and the button that had focus, out of the
  // row, so focus goes to the line that now says it was reported (#1636
  // A41). Only after a recording here: a row reported before the page
  // loaded leaves focus where the page put it.
  const [isRecorded, setIsRecorded] = useState(false);
  const focusReported = useFocusWhen(isRecorded);
  const form = useFormSubmit({
    carry: "page",
    schema: ncmecReportInput(),
    action: (values) => recordReport({ data: values }),
    successMessage: "Report recorded.",
    refusal: {
      matches: (result) => result.outcome === "gone",
      answer: () => {
        setIsGone(true);
      },
    },
    // Only a recording reaches here: `gone` is answered above.
    onSuccess: (result) => {
      setHeld({ ...held, ...result });
      setIsRecorded(true);
    },
  });
  return (
    <li data-part="quarantine-record" className={RECORD_PANEL}>
      <RecordHead
        naming={{
          subjectType: held.subjectType,
          subjectId: held.subjectId,
          tag: "Quarantine",
        }}
        date={{
          part: "quarantined-at",
          label: `Held ${yearDayLabel(held.quarantinedAt)}`,
        }}
      />
      <span className="flex flex-col gap-1">
        <span className="text-micro text-quiet">
          <Mono step="xs">Uploader {held.uploaderId}</Mono>
        </span>
        <span data-part="retain-until" className="text-micro text-ink">
          <Mono step="xs">Kept until {yearDayLabel(held.retainUntil)}</Mono>
        </span>
        <span
          ref={focusReported}
          data-part="ncmec"
          tabIndex={-1}
          className="text-micro text-ink"
        >
          <Bracketed>
            {held.ncmecReportedAt === null
              ? "not reported to NCMEC"
              : `reported to NCMEC ${yearDayLabel(held.ncmecReportedAt)}`}
          </Bracketed>
          {held.ncmecReportId === null ? undefined : (
            <Mono step="xs">
              {" "}
              <Spoken
                shown={`· report ${held.ncmecReportId}`}
                said={`report number ${held.ncmecReportId}`}
              />
            </Mono>
          )}
        </span>
      </span>
      {/* Round 68: once the report is recorded, the form leaves the row;
          the line above says when, and the status says it happened
          (P3-03). */}
      {isGone ? (
        <span className="text-body">This record is gone: its year was up.</span>
      ) : undefined}
      {isGone || held.ncmecReportedAt === null ? undefined : (
        <FormStatus>{form.status}</FormStatus>
      )}
      {isGone || held.ncmecReportedAt !== null ? undefined : (
        // A hairline above the card's form, as above a queue card's bar:
        // on a wrapper, since the form keeps to the column and its own
        // rule stopped there (#1137 DESK-02).
        <div data-part="record-bar" className={RECORD_BAR}>
          <DeskForm
            form={form}
            className="flex flex-col gap-4"
            onSubmit={() => {
              void form.submit({
                recordId: held.id,
                reportId,
                seenReportedAt: held.ncmecReportedAt,
                seenReportId: held.ncmecReportId,
              });
            }}
            submit={{
              label: "Record the NCMEC report",
              pendingLabel: "Recording",
            }}
          >
            <TextField
              name="reportId"
              label="CyberTipline report number"
              hint="Optional. Record it once the report is filed; it is then kept a year from now."
              value={reportId}
              onChange={setReportId}
              field={form.field}
              error={form.fieldErrors.reportId}
            />
          </DeskForm>
        </div>
      )}
    </li>
  );
}
