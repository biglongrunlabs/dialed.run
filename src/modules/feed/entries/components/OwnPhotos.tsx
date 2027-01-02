import { useRouter } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import type { JSX, ReactNode, RefObject } from "react";

import type { Audience } from "../../../../lib/contracts";
import { newUlid } from "../../../../lib/ids";
import {
  maxPhotosPerEntry,
  photoAcceptAttribute,
  photoProblem,
} from "../../../../lib/photo-constraints";
import type { UploadRefusal } from "../../../../lib/photo-refusal";
import {
  BAND_PILL,
  FailureBand,
  inFlight,
  Mono,
  PendingLabel,
  QUIET_CANCEL,
  QUIET_PILL,
  Spoken,
  useControlAction,
  usePhotoPick,
} from "../../../../ui";
import type { PhotoStep } from "../../../../ui";
import {
  FLAT_ON_THE_FLOOR,
  PHOTO_ADDED,
  PHOTO_DID_NOT_UPLOAD,
  PHOTO_NOT_ADDED,
  whoWillSee,
} from "../added-photo-words";
import { PhotoPager } from "./PhotoPager";
import type { DeletePhotoProps } from "./RetractEntry";

/**
 * The runner's own photos on D, and the way to add one after the kit is
 * saved (Round 74 · 441, #2614).
 *
 * - **Add photo** sits under the photos, with the kit step's count beside
 *   it, and leaves with its count once the run has all it can hold.
 * - **Every photo goes through W3's blur first** (R-102), which says who
 *   will see it: the run may be shared already.
 * - **The photo shows at once, last, and is not on the run until the
 *   server has it**: no delete, and the count stays. One at a time.
 * - **A failure takes the button's place.** Try again sends the same
 *   bytes under the same key (law 8b), with no second blur. A refusal says
 *   why and has no Try again; a file we don't take offers Pick another.
 * - **Leaving the page stops the upload.** Bytes the server already has in
 *   full are a photo on the run all the same.
 *
 * Mount it under the run's id: what one run was being sent is nothing to
 * the next.
 */
export interface OwnPhotosProps {
  entry: Readonly<{
    id: string;
    audience: Audience;
    underReview: boolean;
    photoKeys: readonly string[];
    photosBeingChecked: readonly string[] | undefined;
  }>;
  deletePhoto: DeletePhotoProps["deletePhoto"];
  onPhotoDeleted: () => void;
  onNoneLeft: () => void;
  uploadPhoto: UploadPhotoFn;
  /**
  W3's blur, the route's: a module may not reach another's component.
  */
  renderPhotoStep: PhotoStep;
  /**
  The screen's one status region: what it is saying now, and a way to say more.
  */
  status: string;
  onStatus: (sentence: string) => void;
}

type UploadPhotoFn = (input: {
  data: FormData;
  signal: AbortSignal;
}) => Promise<
  | { key: string }
  | { refusal: string; refused: Readonly<Pick<UploadRefusal, "reason">> }
>;

/**
 * A photo through the blur: its bytes, the key every try sends it under,
 * the address its preview is drawn from, and what stops its upload.
 */
interface BlurredPhoto {
  file: File;
  key: string;
  url: string;
  leaving: AbortController;
}

/**
Why a photo was turned away, and whether another file is the way on.
*/
interface TurnedAway {
  reason: string;
  canPickAnother: boolean;
}

/**
Whether a refusal is about the file, so that another one may pass.
*/
function isAboutTheFile(reason: UploadRefusal["reason"]): boolean {
  return reason === "type" || reason === "too-large" || reason === "unreadable";
}

/**
The band's words as the status region says them.
*/
function saidOf(message: string): string {
  return `${PHOTO_NOT_ADDED}. ${message}`;
}

function useAddedPhoto({
  entry,
  uploadPhoto,
  renderPhotoStep,
  onStatus,
}: Pick<
  OwnPhotosProps,
  "entry" | "uploadPhoto" | "renderPhotoStep" | "onStatus"
>) {
  const router = useRouter();
  const [photo, setPhoto] = useState<BlurredPhoto>();
  const [turnedAway, setTurnedAway] = useState<TurnedAway>();
  // Where this photo is stored, once it is.
  const [storedKey, setStoredKey] = useState<string>();

  function turnAway(why: TurnedAway): void {
    setTurnedAway(why);
    onStatus(saidOf(why.reason));
  }

  const sending = useControlAction({
    kicker: PHOTO_NOT_ADDED,
    action: async ({ file, key, leaving: { signal } }: BlurredPhoto) => {
      const upload = new FormData();
      upload.append("entryId", entry.id);
      upload.append("photo", file);
      upload.append("idempotencyKey", key);
      const answer = await uploadPhoto({ data: upload, signal });
      // The runner has left: this page has nothing more to say, and the
      // one they are on is not ours to load again.
      if (signal.aborted) return;
      if ("refusal" in answer) {
        turnAway({
          reason: answer.refusal,
          canPickAnother: isAboutTheFile(answer.refused.reason),
        });
        setPhoto(undefined);
      } else {
        setStoredKey(answer.key);
        onStatus(PHOTO_ADDED);
        await router.invalidate();
      }
    },
  });

  const pick = usePhotoPick({
    renderPhotoStep,
    note: whoWillSee(entry),
    onReady: (file) => {
      const ready = {
        file,
        key: newUlid(),
        url: URL.createObjectURL(file),
        leaving: new AbortController(),
      };
      setTurnedAway(undefined);
      setStoredKey(undefined);
      setPhoto(ready);
      void sending.run(ready);
    },
  });

  // As the photo leaves, or the page does: nothing more of it is sent, and
  // its preview's address is let go.
  useEffect(() => {
    if (photo === undefined) return;
    return () => {
      photo.leaving.abort();
      URL.revokeObjectURL(photo.url);
    };
  }, [photo]);

  const didFail = sending.failure !== undefined;
  useEffect(() => {
    if (didFail) onStatus(saidOf(PHOTO_DID_NOT_UPLOAD));
  }, [didFail, onStatus]);

  // The preview gives way in the render that first has the stored photo:
  // never drawn twice, and never missing from the row between the two, which
  // would turn it back to the first photo.
  const isStored = storedKey !== undefined;
  if (isStored && photo !== undefined && entry.photoKeys.includes(storedKey)) {
    setPhoto(undefined);
  }

  return {
    sendingSrc: photo?.url,
    isSending: sending.pending,
    // Still here and not on its way. Not read from the action's failure,
    // which a terms or unconfirmed refusal leaves empty for the root's
    // sheet to answer, with the photo still to send.
    hasFailed: photo !== undefined && !sending.pending && !isStored,
    turnedAway,
    step: pick.step(onStatus),
    /**
    For whichever file input is there: W3 gives it focus back as it closes.
    */
    inputRef: pick.wellRef,
    onFiles: (files: FileList | null): void => {
      // No list, or an empty one: the picker was dismissed.
      const file = files?.[0];
      if (file === undefined || sending.pending) return;
      const reason = photoProblem(file);
      if (reason === undefined) pick.pick(file);
      else turnAway({ reason, canPickAnother: true });
    },
    tryAgain: (): void => {
      onStatus("");
      sending.retry();
    },
    remove: (): void => {
      onStatus("");
      setPhoto(undefined);
    },
    /**
    A photo came off the run, so what turned the last one away may have too.
    */
    forgetRefusal: (): void => {
      setTurnedAway(undefined);
    },
  };
}

type AddedPhoto = ReturnType<typeof useAddedPhoto>;

/**
 * What is under the photos: the way to add one, what became of the last
 * one, or nothing, on a run with all it can hold.
 */
function footOf(
  { hasFailed, turnedAway }: AddedPhoto,
  count: number,
): "failed" | "turned-away" | "add" | "none" {
  if (hasFailed) return "failed";
  if (turnedAway !== undefined) return "turned-away";
  return count < maxPhotosPerEntry ? "add" : "none";
}

export function OwnPhotos(props: Readonly<OwnPhotosProps>): JSX.Element {
  const { entry, deletePhoto, onPhotoDeleted, onNoneLeft } = props;
  const added = useAddedPhoto(props);
  const count = entry.photoKeys.length;
  const foot = footOf(added, count);
  const groupRef = useRef<HTMLDivElement>(null);
  useFocusKept(groupRef, foot);

  return (
    <div ref={groupRef} data-part="own-photos" className="flex flex-col gap-4">
      <PhotoPager
        photoKeys={entry.photoKeys}
        beingChecked={entry.photosBeingChecked}
        sendingSrc={added.sendingSrc}
        deletePhoto={deletePhoto}
        onPhotoDeleted={() => {
          added.forgetRefusal();
          onPhotoDeleted();
        }}
        onNoneLeft={onNoneLeft}
      />
      {foot === "add" ? <AddPhoto count={count} added={added} /> : undefined}
      {foot === "failed" ? (
        <DidNotUpload added={added} status={props.status} />
      ) : undefined}
      {added.turnedAway === undefined ? undefined : (
        <PhotoTurnedAway
          why={added.turnedAway}
          added={added}
          status={props.status}
        />
      )}
      {added.step}
    </div>
  );
}

/**
 * Focus, when the control that held it has left: to what took its place
 * under the photos, or to the last photo's delete once a run is full. Only
 * when it fell to the page, so a runner who moved on is left where they are.
 */
function useFocusKept(
  groupRef: RefObject<HTMLDivElement | null>,
  foot: ReturnType<typeof footOf>,
): void {
  const last = useRef(foot);
  useEffect(() => {
    if (last.current === foot) return;
    last.current = foot;
    const { activeElement, body } = globalThis.document;
    if (activeElement !== body) return;
    const band = groupRef.current?.querySelector<HTMLElement>(
      ':scope [data-part="photos-foot"]',
    );
    const control = band?.querySelector<HTMLElement>(
      ":scope button, :scope input",
    );
    const deletes =
      groupRef.current?.querySelectorAll<HTMLElement>(":scope li button");
    (control ?? band ?? [...(deletes ?? [])].at(-1))?.focus();
  }, [groupRef, foot]);
}

function AddPhoto({
  count,
  added,
}: Readonly<{ count: number; added: AddedPhoto }>): JSX.Element {
  const hintId = useId();
  const counted = `${String(count)} of ${String(maxPhotosPerEntry)}`;
  return (
    <div data-part="photos-foot" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <FilePill
          added={added}
          className={QUIET_PILL}
          describedBy={count === 0 ? hintId : undefined}
        >
          <PendingLabel
            label="Add photo"
            pendingLabel="Sending"
            pending={added.isSending}
          />
        </FilePill>
        <Mono step="xs" className="text-muted">
          <Spoken shown={`Photos · ${counted}`} said={`Photos, ${counted}`} />
        </Mono>
      </div>
      {count === 0 ? (
        <p id={hintId} className="m-0 text-small text-quiet">
          {FLAT_ON_THE_FLOOR}
        </p>
      ) : undefined}
    </div>
  );
}

/**
The input is inside its label, so the ring its focus draws is the pill's.
*/
const RING_CLASS =
  "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink";

/**
 * A pill that opens the picker: the file input inside its label, as the
 * kit step's add box is, so it needs no script to open and a keyboard
 * reaches the input itself.
 */
function FilePill({
  added,
  className,
  describedBy,
  children,
}: Readonly<{
  added: AddedPhoto;
  className: string;
  describedBy: string | undefined;
  children: ReactNode;
}>): JSX.Element {
  return (
    <label className={`target ${className} ${RING_CLASS}`}>
      {children}
      <input
        ref={added.inputRef}
        type="file"
        accept={photoAcceptAttribute()}
        aria-describedby={describedBy}
        {...inFlight(added.isSending)}
        className="sr-only"
        onClick={(event) => {
          // One photo at a time: no picker while one is on its way.
          if (added.isSending) event.preventDefault();
        }}
        onChange={(event) => {
          added.onFiles(event.target.files);
          // So the same file can be picked again after a refusal.
          event.target.value = "";
        }}
      />
    </label>
  );
}

/**
The upload failed: the same photo again, or not at all.
*/
function DidNotUpload({
  added,
  status,
}: Readonly<{ added: AddedPhoto; status: string }>): JSX.Element {
  const messageId = useId();
  return (
    <NotAdded
      message={PHOTO_DID_NOT_UPLOAD}
      messageId={messageId}
      status={status}
    >
      <div className="flex flex-wrap items-center gap-5">
        <button
          type="button"
          aria-describedby={messageId}
          onClick={added.tryAgain}
          className={`target ${BAND_PILL}`}
        >
          Try again
        </button>
        <button
          type="button"
          onClick={added.remove}
          className={`target ${QUIET_CANCEL}`}
        >
          Remove it
        </button>
      </div>
    </NotAdded>
  );
}

/**
The photo was refused: why, and another one where that is the way on.
*/
function PhotoTurnedAway({
  why,
  added,
  status,
}: Readonly<{
  why: TurnedAway;
  added: AddedPhoto;
  status: string;
}>): JSX.Element {
  const messageId = useId();
  return (
    <NotAdded message={why.reason} messageId={messageId} status={status}>
      {why.canPickAnother ? (
        <FilePill
          added={added}
          className={`inline-flex items-center ${BAND_PILL}`}
          describedBy={messageId}
        >
          Pick another
        </FilePill>
      ) : undefined}
    </NotAdded>
  );
}

/**
 * The band in Add photo's place. Focusable from script only, for a refusal
 * with nothing to press (`useFocusKept`).
 */
function NotAdded({
  message,
  messageId,
  status,
  children,
}: Readonly<{
  message: string;
  messageId: string;
  status: string;
  children: ReactNode;
}>): JSX.Element {
  return (
    <div data-part="photos-foot" tabIndex={-1}>
      <FailureBand
        kicker={PHOTO_NOT_ADDED}
        message={message}
        messageId={messageId}
        // Heard once (#1123): from the region while it says this.
        isHeard={status === saidOf(message)}
      >
        {children}
      </FailureBand>
    </div>
  );
}
