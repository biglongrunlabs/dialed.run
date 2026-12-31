import { useQuery } from "@tanstack/react-query";
import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";

import type { Units } from "../../../../lib/contracts";
import { newUlid } from "../../../../lib/ids";
import {
  classifyFailure,
  FileWell,
  FlowStep,
  FormFailureBand,
  FormStatus,
  LOG_FLOW,
} from "../../../../ui";
import { ScopedQueries } from "../../../../ui/ScopedQueries";
import type { FormFailure } from "../../../../ui";
import {
  STALL_AFTER_MS,
  importPollIntervalMs,
  isReading,
} from "../import-polling";
import type { ImportOutcomeInput } from "../../inputs";
import type { FileUpload, ImportOutcome } from "../imports";
import { checkUpload, parseFailureSentence } from "../../upload-limits";
import { GarminImport } from "../../garmin/components/GarminImport";
import type { GarminImportActions } from "../../garmin/components/GarminImport";
import { weatherSaid } from "../../components/ConditionsBlock";
import {
  ALREADY_LOGGED,
  DuplicateCard,
  focusIfLost,
  ParsedCard,
  parsedSentence,
} from "./ParsedCard";
import type { Region, Retime } from "./ParsedCard";

/**
 * The server functions, handed in rather than imported: `../../functions`
 * pulls in TanStack Start's virtual server entry, and no test can import a
 * file that reaches it.
 */
export interface UploadFormProps {
  upload: (input: { data: FormData }) => Promise<FileUpload>;
  getOutcome: (input: {
    data: ImportOutcomeInput;
  }) => Promise<ImportOutcome | undefined>;
  retime: Retime;
  units: Units;
  /**
  The owner's "Import from Garmin" (plan 160), when it is on.
  */
  garmin?: GarminImportActions | undefined;
}

/**
 * The failure a slow read gets. Its kind comes from the classifier: a read
 * our end has not finished is our end's failure.
 */
const STALLED: FormFailure = {
  ...classifyFailure(undefined),
  message: "Our end is slow. Your file is fine.",
};

/**
 * A file on its way: the file, and the key its sending is retried under
 * (law 8b) — minted once per choice of file, so a retry after a dropped
 * connection is the same upload and not a second one.
 */
interface Attempt {
  file: File;
  key: string;
}

function freshAttempt(file: File): Attempt {
  return { file, key: newUlid() };
}

/**
 * An import A1 is watching: the one it made, what its card calls it, and
 * how to send the same thing again — the same upload under the same key,
 * or the same Garmin tap under its key (law 8b).
 */
interface Watched {
  importId: string;
  label: string;
  /**
  The label as a screen reader is told it, where it is not the label: a
  Garmin import's has a time in it, said in words.
  */
  said?: string;
  /**
  What the parsed card's strip names, where it is not the label: a Garmin
  import has no file, so its card reads FROM GARMIN (round 41 #87, G9).
  */
  strip?: string;
  resend: () => void;
}

/**
 * The drop zone, in whichever of its states the step is in. One well —
 * `ui/FileWell`, shared with every photo — so only the words are A1's.
 */
function DropZone({
  filename,
  pending,
  error,
  onFiles,
}: Readonly<{
  filename: string;
  pending: boolean;
  error: string | undefined;
  onFiles: (files: FileList | null) => void;
}>): JSX.Element {
  return (
    <FileWell
      part="drop-zone"
      copy={{
        kicker: "GPX / TCX / FIT",
        label: "Drop a file, or browse",
        overLabel: "Let go to read it",
        pendingLabel: `Reading ${filename}`,
        hint: "From your watch export or any tracking app.",
      }}
      pending={pending}
      accept=".fit,.gpx,.tcx"
      error={error}
      // Heard once (#1123): every sentence the well shows, the step's
      // region says as it arrives (`refuse` says a refusal, the watch a
      // failed read), so the drawn copy is the eye's. The field is still
      // described by it, which a hidden node keeps.
      isErrorHeard
      onFiles={onFiles}
    />
  );
}

/**
 * A1: upload and auto-conditions, in place. It never navigates while a file
 * is read; every outcome shows here.
 *
 * A file that would not parse is a field failure on the well, since the fix
 * is another file. A dropped connection or a stall is the form's failure
 * band, never the well's.
 */
export function UploadForm(props: Readonly<UploadFormProps>): JSX.Element {
  // A status that changes on the server after the page renders polls in
  // its own scoped client.
  return (
    <ScopedQueries>
      <FlowStep step={LOG_FLOW.intake}>
        <div className="flex flex-col gap-3">
          <UploadFlow {...props} />
        </div>
      </FlowStep>
    </ScopedQueries>
  );
}

/**
 * Before a file has become a run, the well is the whole screen, in the
 * page's one column (R55·233: A1 has no rail).
 */
const BEFORE_THE_RUN = "flex flex-col gap-3";

/**
 * Focus back into the well, when it has just come back in place of what
 * had focus — the well of the step before, the card's Replace, a band's
 * Try again — and taken focus to the page itself with it.
 */
function focusWell(zone: HTMLElement | null): void {
  focusIfLost(zone?.querySelector<HTMLElement>("input[type='file']"));
}

/**
 * The step's one status region, mounted outside everything A1 swaps, because
 * a region that mounts with its words says nothing. After the well or card it
 * is about, in reading order, and second in both of `UploadFlow`'s branches,
 * so the swap keeps this one mounted.
 */
function Told({ said }: Readonly<{ said: string }>): JSX.Element {
  return <FormStatus>{said}</FormStatus>;
}

function UploadFlow({
  upload,
  getOutcome,
  retime,
  units,
  garmin,
}: Readonly<UploadFormProps>): JSX.Element {
  const [sending, setSending] = useState<Attempt | undefined>();
  const [watching, setWatching] = useState<Watched | undefined>();
  const [refusal, setRefusal] = useState<string | undefined>();
  const [failed, setFailed] = useState<
    { failure: FormFailure; attempt: Attempt } | undefined
  >();
  // The import that has been reading too long. Its id rather than a flag, so
  // one left from an import the runner has moved on from marks nothing.
  const [stalledId, setStalledId] = useState<string | undefined>();
  // What the step last told a screen reader, and whether the well has been
  // left once — after which, coming back, it takes the focus it lost.
  const [said, setSaid] = useState("");
  const [hasLeft, setHasLeft] = useState(false);
  // A timer, not a clock read at render time: an import whose row stops
  // changing causes no re-render, so a stall worked out while rendering could
  // never fire. Keyed on the watched object rather than its id, so a retry
  // under the same import gets twenty seconds of its own.
  useEffect(() => {
    if (watching === undefined) return;
    const timer = globalThis.setTimeout(() => {
      setStalledId(watching.importId);
    }, STALL_AFTER_MS);
    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [watching]);

  async function send(attempt: Attempt): Promise<void> {
    // The well stays reachable while it works, so a second file mid-send has
    // to stop here.
    if (sending !== undefined) return;
    setSending(attempt);
    setSaid(`Reading ${attempt.file.name}.`);
    setHasLeft(true);
    // A send starts its own twenty seconds: a retry of a stalled import
    // comes back to the same import, and must not arrive already stalled.
    setStalledId(undefined);
    setRefusal(undefined);
    setFailed(undefined);
    setWatching(undefined);
    try {
      const form = new FormData();
      form.set("file", attempt.file);
      form.set("idempotencyKey", attempt.key);
      const started = await upload({ data: form });
      // Over the day's uploads: refused as a wrong file is, in the well.
      if (!started.isStarted) {
        refuse(started.refusal);
        return;
      }
      const { importId } = started;
      setWatching({
        importId,
        label: attempt.file.name,
        // The same attempt, key and all (law 8b). The first import is
        // still in the queue: a new key would start a second parse of the
        // same file, and whichever landed second would come back "Already
        // logged" about the runner's own retry.
        resend: () => {
          void send(attempt);
        },
      });
    } catch (error: unknown) {
      const failure = classifyFailure(error);
      setFailed({ failure, attempt });
      setSaid(`Nothing saved. ${failure.message}`);
    } finally {
      setSending(undefined);
    }
  }

  function onFiles(files: FileList | null): void {
    if (files === null) return;
    const file = files[0];
    if (file === undefined) return;
    const check = checkUpload(file);
    if (check.ok) {
      void send(freshAttempt(file));
      return;
    }
    refuse(check.problem);
  }

  function refuse(problem: string): void {
    setRefusal(problem);
    setSaid(problem);
    setWatching(undefined);
    setFailed(undefined);
  }

  if (watching !== undefined) {
    return (
      <>
        <ImportWatch
          // A new import is a new watch: its own poll, and its own record of
          // what has been said.
          key={watching.importId}
          watched={watching}
          isStalled={stalledId === watching.importId}
          config={{ getOutcome, retime, units }}
          actions={{
            onFiles,
            onResend: watching.resend,
            onReplace: () => {
              setWatching(undefined);
              setHasLeft(true);
            },
            region: { told: said, say: setSaid },
          }}
        />
        <Told said={said} />
      </>
    );
  }

  return (
    <>
      <div className={BEFORE_THE_RUN} ref={hasLeft ? focusWell : undefined}>
        <DropZone
          filename={sending?.file.name ?? ""}
          pending={sending !== undefined}
          error={refusal}
          onFiles={onFiles}
        />
        {failed === undefined ? undefined : (
          <FormFailureBand
            failure={failed.failure}
            onRetry={() => {
              // The same key: a send that may have landed before the
              // connection dropped cannot become two uploads.
              void send(failed.attempt);
            }}
          />
        )}
        {garmin === undefined ? undefined : (
          <GarminImport
            actions={garmin}
            units={units}
            onImport={(started) => {
              setStalledId(undefined);
              setRefusal(undefined);
              setFailed(undefined);
              setWatching(started);
            }}
          />
        )}
      </div>
      <Told said={said} />
    </>
  );
}

/**
 * What `ImportWatch` only forwards, apart from what it decides on.
 */
type WatchConfig = Pick<UploadFormProps, "getOutcome" | "retime" | "units">;

interface WatchActions {
  onFiles: (files: FileList | null) => void;
  onResend: () => void;
  onReplace: () => void;
  region: Region;
}

/**
 * What a watched import has to say: the file's news, and the weather's,
 * which comes later under the same card. Nothing where there is no news —
 * a row we cannot use, which leaves the well at rest.
 */
interface Heard {
  file: string | undefined;
  weather: string | undefined;
}

/**
 * The words are the screen's own where it has them: the strip's "Parsed",
 * the receipt's "Already logged", the well's reading label and failure
 * sentence, the band's kicker and sentence.
 */
function heardOf(
  data: ImportOutcome | undefined,
  isStalled: boolean,
  names: { said: string; strip: string },
): Heard {
  // Reading first: neither status it waits on is "done" or "duplicate",
  // so the order changes nothing, and past it there is always an answer.
  if (data === undefined || isReading(data.status)) {
    return {
      file: isStalled
        ? `Nothing saved. ${STALLED.message}`
        : `Reading ${names.said}.`,
      weather: undefined,
    };
  }
  const { run } = data;
  if (run !== undefined && data.status === "done") {
    return { file: parsedSentence(names.strip), weather: weatherSaid(run) };
  }
  if (run !== undefined && data.status === "duplicate") {
    return { file: `${ALREADY_LOGGED}.`, weather: undefined };
  }
  return {
    file:
      data.status === "failed"
        ? parseFailureSentence(data.failureReason)
        : undefined,
    weather: undefined,
  };
}

/**
 * What is new since last time: all of it when the file's news changed,
 * only the weather when that alone did — so a card whose weather lands
 * says "Weather found." and not its file again. Asked only when one of the
 * two changed, so the same file means new weather. Nothing when there is
 * nothing to say.
 */
function newsSince(before: Heard | undefined, now: Heard): string | undefined {
  const parts =
    before !== undefined && now.file === before.file
      ? [now.weather]
      : [now.file, now.weather];
  const news = parts.filter((part) => part !== undefined).join(" ");
  return news === "" ? undefined : news;
}

/**
 * Says each piece of news once, as it arrives. The last thing heard is a
 * ref, not state: it changes nothing on screen.
 */
function useTell(
  file: string | undefined,
  weather: string | undefined,
  say: (sentence: string) => void,
): void {
  const before = useRef<Heard | undefined>(undefined);
  useEffect(() => {
    const now = { file, weather };
    const news = newsSince(before.current, now);
    before.current = now;
    if (news !== undefined) say(news);
  }, [file, weather, say]);
}

/**
What one ask brought back.
*/
interface Polled {
  answer: ImportOutcome | undefined;
}

/**
 * One import, watched until it settles — and, when it does, the card that
 * replaces the well.
 */
function ImportWatch({
  watched,
  isStalled,
  config,
  actions,
}: Readonly<{
  watched: Watched;
  isStalled: boolean;
  config: WatchConfig;
  actions: WatchActions;
}>): JSX.Element {
  const { importId, label } = watched;
  const strip = watched.strip ?? label;
  const { getOutcome, retime, units } = config;
  const { onFiles, onResend, onReplace, region } = actions;
  const outcome = useQuery({
    // The import alone: the client is this form's own, so nothing else
    // shares its keys — and a new import must never be served the last
    // one's answer.
    queryKey: [importId],
    // A row this runner cannot see yet answers `undefined`, which TanStack
    // Query refuses as data ("Query data cannot be undefined") and counts as
    // an error. It is an answer — still waiting — so it travels wrapped.
    queryFn: async ({ client, queryKey }): Promise<Polled> => {
      const last = client.getQueryData<Polled>(queryKey);
      const isUnreadTold = last?.answer?.run?.isWeatherUnread;
      return { answer: await getOutcome({ data: { importId, isUnreadTold } }) };
    },
    select: (polled) => polled.answer,
    // Answers and failures both count against the budget: a poll that
    // errors is still a poll, and the budget is what stops a tab asking
    // forever.
    refetchInterval: (query) =>
      importPollIntervalMs(
        query.state.data?.answer,
        query.state.dataUpdateCount + query.state.errorUpdateCount,
      ),
  });
  const data = outcome.data;
  const heard = heardOf(data, isStalled, {
    said: watched.said ?? label,
    strip,
  });
  useTell(heard.file, heard.weather, region.say);

  if (data?.run !== undefined && data.status === "done") {
    return (
      <ParsedCard
        filename={strip}
        run={data.run}
        units={units}
        retime={retime}
        region={region}
        onRetimed={() => {
          void outcome.refetch();
        }}
        onReplace={onReplace}
      />
    );
  }
  if (data?.run !== undefined && data.status === "duplicate") {
    return (
      <DuplicateCard
        filename={strip}
        run={data.run}
        units={units}
        onReplace={onReplace}
      />
    );
  }

  // Still reading — or a row we cannot see, which is waiting too, and
  // stalls like it.
  const isWaiting = data === undefined || isReading(data.status);
  return (
    <div className={BEFORE_THE_RUN} ref={focusWell}>
      <DropZone
        filename={label}
        pending={isWaiting && !isStalled}
        error={
          data?.status === "failed"
            ? parseFailureSentence(data.failureReason)
            : undefined
        }
        onFiles={onFiles}
      />
      <FormFailureBand
        failure={isWaiting && isStalled ? STALLED : undefined}
        onRetry={onResend}
      />
    </div>
  );
}
