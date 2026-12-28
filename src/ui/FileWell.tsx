import { useId } from "react";
import type { JSX, Ref } from "react";

import { FieldMessage, inFlight, PendingLabel } from "./form";
import { Mono } from "./Mono";
import { Spoken } from "./Spoken";
import { useFileDrop } from "./use-file-drop";
import { messageIdFor } from "./use-form-submit";

/**
 * The box a file is chosen or dropped into and, once there is a photo, the
 * photo itself. For A1's run file and the closet's garment photo; A2's photos
 * are `PhotoRow`'s.
 *
 * `data-state` names the state for the conformance harness: empty, drag-over,
 * uploading, error or filled. A wrong type or size is a field failure under
 * the well, since the fix is another file.
 *
 * - The input is `sr-only` and the ring is on the label: an outline on a
 *   clipped 1px input is invisible.
 * - The label is the control: a visible file input draws the browser's own
 *   unstyleable text.
 * - A dropped file and a chosen file both go through `onFiles`, so the checks,
 *   the blur and the upload are the same.
 */
const WELL_BASE =
  "flex cursor-pointer flex-col items-center gap-2 rounded-field border-2 px-5 py-6 text-center has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink";

/**
 * Solid ink marks both drag-over and error on purpose; the field message tells
 * them apart.
 */
const WELL_RESTING = `${WELL_BASE} border-dashed border-hairline-2`;
const WELL_MARKED = `${WELL_BASE} border-solid border-ink`;
const WELL_OVER = `${WELL_MARKED} bg-panel`;

export interface FileWellCopy {
  /**
   * The mono line above the title. `dotted`'s halves let a dot be said as a
   * comma.
   */
  kicker: string | Readonly<{ shown: string; said: string }>;
  /**
  The rest title, and the control's accessible name.
  */
  label: string;
  /**
   * The rest title from 720 up, where a file can be dropped. Absent, `label`
   * is used at every width.
   */
  wideLabel?: string | undefined;
  /**
  The title while a file is over the well — "Let go to add it".
  */
  overLabel: string;
  pendingLabel: string;
  hint: string;
}

export interface FileWellProps {
  /**
  Round 22's region name: A1 calls its well `drop-zone`, a photo's is
  `photo-well`. The harness diffs by it.
  */
  part: "drop-zone" | "photo-well";
  copy: FileWellCopy;
  pending: boolean;
  accept: string;
  /**
   * What was wrong with the last file — a field failure, so the Form
   * Contract's field message under the well. A dropped connection is not
   * one of these; it belongs on the screen's failure band.
   */
  error?: string | undefined;
  /**
   * Whether the status region is saying `error` now: the drawn message is then
   * hidden from a reader, but still in the control's description.
   */
  isErrorHeard?: boolean | undefined;
  /**
   * The photo, when there is one. The well becomes its preview, with
   * Replace (the same input, so the same path) and, if `onRemove` is given,
   * Remove.
   */
  preview?: { src: string; alt: string } | undefined;
  onRemove?: (() => void) | undefined;
  onFiles: (files: FileList | null) => void;
  /**
   * The input — the well's control, whichever state it is in. For a host
   * whose well opens a step (W3's blur) and must take focus back when the
   * step closes (`useReturnFocus`).
   */
  inputRef?: Ref<HTMLInputElement> | undefined;
}

function Title({
  label,
  wideLabel,
  overLabel,
  isOver,
}: Readonly<{
  label: string;
  wideLabel: string | undefined;
  overLabel: string;
  isOver: boolean;
}>): JSX.Element {
  if (isOver) return <>{overLabel}</>;
  if (wideLabel === undefined) return <>{label}</>;
  return (
    <>
      <span className="wide:hidden">{label}</span>
      <span className="hidden wide:inline">{wideLabel}</span>
    </>
  );
}

function WellInput({
  inputRef,
  accept,
  hasError,
  isFilled,
  pending,
  ids,
  message,
  onFiles,
}: Readonly<{
  inputRef: FileWellProps["inputRef"];
  accept: string;
  hasError: boolean;
  isFilled: boolean;
  pending: FileWellProps["pending"];
  ids: ReturnType<typeof wellIds>;
  message: string | undefined;
  onFiles: FileWellProps["onFiles"];
}>): JSX.Element {
  return (
    <input
      ref={inputRef}
      type="file"
      accept={accept}
      aria-invalid={hasError ? true : undefined}
      // Filled, Replace's label names the input. Empty, the title alone does:
      // the whole well would make a name a sentence long.
      aria-labelledby={isFilled ? undefined : ids.title}
      // Filled, Replace is described by the photo, the thing it replaces
      // (#1125), then by the message.
      aria-describedby={(isFilled
        ? [ids.photo, message]
        : [ids.kicker, ids.hint, message]
      )
        .filter(Boolean)
        .join(" ")}
      {...inFlight(pending)}
      className="sr-only"
      onChange={(event) => {
        onFiles(event.target.files);
      }}
    />
  );
}

function FilledWell({
  part,
  drop,
  preview,
  input,
  onRemove,
  message,
}: Readonly<{
  part: FileWellProps["part"];
  drop: ReturnType<typeof useFileDrop>;
  preview: { src: string; alt: string; id: string };
  input: JSX.Element;
  onRemove: FileWellProps["onRemove"];
  message: JSX.Element;
}>): JSX.Element {
  return (
    <div className="flex flex-col gap-2">
      <div
        {...drop.handlers}
        data-part={part}
        data-state={drop.isOver ? "drag-over" : "filled"}
        // `overflow-hidden` holds the 4:3: a box with an aspect ratio still
        // grows to fit a square or portrait photo.
        className={
          drop.isOver
            ? "aspect-4/3 w-full overflow-hidden wide:max-h-80 rounded-field border-2 border-ink bg-panel"
            : "aspect-4/3 w-full overflow-hidden wide:max-h-80 rounded-field border border-hairline bg-photo"
        }
      >
        <img
          id={preview.id}
          src={preview.src}
          alt={preview.alt}
          className="h-full w-full object-contain"
        />
      </div>
      <div data-part="well-actions" className="flex gap-5">
        {/* Replace is the well's own input, so a replacement takes the
            same path — checks, W3's blur, upload — as the first photo. */}
        <label className="target inline-flex cursor-pointer items-center text-body font-semibold underline underline-offset-4 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
          Replace
          {input}
        </label>
        {onRemove === undefined ? undefined : (
          <button
            type="button"
            // The photo it removes (#1125): "Remove" alone sat beside
            // "Delete, <the piece>" with no object.
            aria-describedby={preview.id}
            onClick={onRemove}
            className="target cursor-pointer border-none bg-transparent p-0 text-body font-semibold text-quiet underline underline-offset-4"
          >
            Remove
          </button>
        )}
      </div>
      {message}
    </div>
  );
}

export function FileWell(props: Readonly<FileWellProps>): JSX.Element {
  const { part, copy, pending, accept, error, preview, onRemove, onFiles } =
    props;
  const drop = useFileDrop(onFiles);
  const ids = wellIds(useId());
  const message = error === undefined ? undefined : messageIdFor(part);
  const drawnMessage = (
    <FieldMessage name={part} error={error} isHeard={props.isErrorHeard} />
  );
  const isFilled = preview !== undefined && !pending;
  const input = (
    <WellInput
      inputRef={props.inputRef}
      accept={accept}
      hasError={error !== undefined}
      isFilled={isFilled}
      pending={pending}
      ids={ids}
      message={message}
      onFiles={onFiles}
    />
  );

  if (isFilled) {
    return (
      <FilledWell
        part={part}
        drop={drop}
        preview={{ ...preview, id: ids.photo }}
        input={input}
        onRemove={onRemove}
        message={drawnMessage}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <label
        {...drop.handlers}
        data-part={part}
        data-state={wellState(drop.isOver, pending, error)}
        // `target` is written here because `targets-and-focus` reads the
        // constants a class names, and cannot see through `wellClass`.
        className={`target ${wellClass(drop.isOver, error)}`}
      >
        <Mono id={ids.kicker} step="xs" className="text-muted">
          {typeof copy.kicker === "string" ? (
            copy.kicker
          ) : (
            <Spoken {...copy.kicker} />
          )}
        </Mono>
        <span id={ids.title} className="text-lead font-bold text-ink">
          <PendingLabel
            label={
              <Title
                label={copy.label}
                wideLabel={copy.wideLabel}
                overLabel={copy.overLabel}
                isOver={drop.isOver}
              />
            }
            pendingLabel={copy.pendingLabel}
            pending={pending}
          />
        </span>
        <span id={ids.hint} className="text-small text-label">
          {copy.hint}
        </span>
        {input}
      </label>
      {drawnMessage}
    </div>
  );
}

function wellIds(base: string): {
  kicker: string;
  title: string;
  hint: string;
  photo: string;
} {
  return {
    kicker: `${base}-kicker`,
    title: `${base}-title`,
    hint: `${base}-hint`,
    photo: `${base}-photo`,
  };
}

function wellState(
  isOver: boolean,
  isPending: boolean,
  error: string | undefined,
): "drag-over" | "uploading" | "error" | "empty" {
  if (isOver) return "drag-over";
  if (isPending) return "uploading";
  if (error !== undefined) return "error";
  return "empty";
}

function wellClass(isOver: boolean, error: string | undefined): string {
  if (isOver) return WELL_OVER;
  if (error !== undefined) return WELL_MARKED;
  return WELL_RESTING;
}
