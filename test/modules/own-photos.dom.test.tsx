import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { maxPhotoBytes } from "../../src/lib/photo-constraints";
import { OwnPhotos } from "../../src/modules/feed/entries/components/OwnPhotos";
import type { OwnPhotosProps } from "../../src/modules/feed/entries/components/OwnPhotos";
import { BAND_PILL, FormStatus, QUIET_PILL } from "../../src/ui";
import type { PhotoStep } from "../../src/ui";
import { keepAsPicked } from "../photo-steps";
import { renderFeedScreen, unconfirmed } from "./feed-fixtures";
import { saidText } from "./spoken-text";

/**
 * Add photo on a saved run (Round 74 · 441, #2614): the photo is sent from
 * D itself, one at a time, and a failure takes the button's place.
 */
type Upload = OwnPhotosProps["uploadPhoto"];
type Answer = Awaited<ReturnType<Upload>>;
type Entry = OwnPhotosProps["entry"];

const createObjectURL = vi.fn<(file: Blob | MediaSource) => string>();
const revokeObjectURL = vi.fn<(url: string) => void>();

/**
What a handler threw: React hands it to the window, and no test fails for it.
*/
const onThrown = vi.fn<(event: ErrorEvent) => void>();

beforeEach(() => {
  onThrown.mockReset();
  globalThis.addEventListener("error", onThrown);
  let made = 0;
  createObjectURL.mockReset().mockImplementation(() => {
    made += 1;
    return `blob:${String(made)}`;
  });
  revokeObjectURL.mockReset();
  vi.spyOn(URL, "createObjectURL").mockImplementation(createObjectURL);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(revokeObjectURL);
});

afterEach(() => {
  globalThis.removeEventListener("error", onThrown);
  vi.restoreAllMocks();
  expect(onThrown).not.toHaveBeenCalled();
});

function jpeg(name = "kit.jpg"): File {
  return new File(["x"], name, { type: "image/jpeg" });
}

/**
What the page's next read of the run adds, as `router.invalidate` brings it.
*/
const next: { bring: (patch: Partial<Entry>) => void } = {
  bring: () => {
    throw new Error("not mounted");
  },
};

function Page({
  start,
  ...props
}: Readonly<{
  start: Partial<Entry>;
  uploadPhoto: Upload;
  renderPhotoStep: PhotoStep;
  onNoneLeft: () => void;
}>) {
  const [entry, setEntry] = useState<Entry>({
    id: "01ENTRY",
    audience: "private",
    underReview: false,
    photoKeys: [],
    photosBeingChecked: [],
    ...start,
  });
  const [status, setStatus] = useState("");
  next.bring = (patch) => {
    setEntry((held) => ({ ...held, ...patch }));
  };
  return (
    <>
      <OwnPhotos
        {...props}
        deletePhoto={() => Promise.resolve()}
        entry={entry}
        onPhotoDeleted={() => {
          setStatus("Photo deleted.");
        }}
        status={status}
        onStatus={setStatus}
      />
      <FormStatus>{status}</FormStatus>
      <button type="button">Elsewhere</button>
    </>
  );
}

async function page({
  start = {},
  uploadPhoto = vi.fn<Upload>(() => Promise.resolve({ key: "e/new" })),
  renderPhotoStep = keepAsPicked,
}: Partial<
  Pick<OwnPhotosProps, "uploadPhoto" | "renderPhotoStep"> & {
    start: Partial<Entry>;
  }
> = {}) {
  const onNoneLeft = vi.fn();
  const view = await renderFeedScreen(
    <Page
      start={start}
      uploadPhoto={uploadPhoto}
      renderPhotoStep={renderPhotoStep}
      onNoneLeft={onNoneLeft}
    />,
  );
  const invalidate = vi
    .spyOn(view.router, "invalidate")
    .mockImplementation(() => Promise.resolve());
  return { ...view, invalidate, uploadPhoto, onNoneLeft };
}

function addPhoto(): HTMLElement {
  return screen.getByLabelText(/Add photo/u);
}

function region(): HTMLElement {
  return screen.getByRole("status");
}

function band(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-part="failure-band"]');
}

function photos(): string[] {
  return [...document.querySelectorAll("li img")].map(
    (img) => img.getAttribute("src") ?? "",
  );
}

function counted(): string {
  const shown = screen.getByText(/^Photos · /u).closest("div");
  if (shown === null) throw new Error("no count");
  return saidText(shown);
}

/**
An upload the test answers when it is ready to.
*/
function held() {
  const answers: PromiseWithResolvers<Answer>[] = [];
  const uploadPhoto = vi.fn<Upload>(() => {
    const answer = Promise.withResolvers<Answer>();
    answers.push(answer);
    return answer.promise;
  });
  return { uploadPhoto, answers };
}

/**
An upload the server turns away.
*/
function refusing(
  refusal: string,
  reason:
    "day-limit" | "held" | "kit-full" | "type" | "too-large" | "unreadable",
): Upload {
  return () => Promise.resolve({ refusal, refused: { reason } });
}

const DROPPED = () => Promise.reject(new TypeError("Failed to fetch"));

describe("Add photo", () => {
  it("is a quiet pill with the count beside it, and the hint only with none", async () => {
    await page();
    const pill = addPhoto().closest("label");
    expect(pill).toHaveClass(...QUIET_PILL.split(" "), "target");
    expect(pill).toHaveClass("has-[:focus-visible]:outline-2");
    expect(addPhoto()).toHaveAttribute(
      "accept",
      "image/jpeg,image/png,image/webp",
    );
    expect(addPhoto()).toHaveAccessibleDescription(
      "Flat on the floor works best.",
    );
    expect(counted()).toContain("Photos, 0 of 4");

    act(() => {
      next.bring({ photoKeys: ["e/a", "e/b"] });
    });
    expect(screen.queryByText("Flat on the floor works best.")).toBeNull();
    expect(addPhoto()).not.toHaveAttribute("aria-describedby");
    expect(counted()).toContain("Photos, 2 of 4");
    // Under the photos.
    expect(
      document
        .querySelector('[data-part="photo-pager"]')
        ?.compareDocumentPosition(addPhoto()),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("goes with its count at four, and comes back once one is deleted", async () => {
    await page({ start: { photoKeys: ["e/a", "e/b", "e/c", "e/d"] } });
    expect(screen.queryByLabelText(/Add photo/u)).toBeNull();
    expect(screen.queryByText(/^Photos · /u)).toBeNull();
    // A page that opens full takes no focus.
    expect(document.body).toHaveFocus();
    act(() => {
      next.bring({ photoKeys: ["e/a", "e/b", "e/c"] });
    });
    expect(addPhoto()).toBeInTheDocument();
  });

  it("tags what is being checked", async () => {
    await page({
      start: { photoKeys: ["e/a", "e/b"], photosBeingChecked: ["e/b"] },
    });
    expect(
      document.querySelectorAll('[data-part="photo-checking"]'),
    ).toHaveLength(1);
  });

  it("goes through the blur, told who will see it, and sends what that hands back", async () => {
    const blurred = jpeg("blurred.jpg");
    const notes: (string | undefined)[] = [];
    const step: PhotoStep = (_file, onReady, _announce, _cancel, note) => {
      notes.push(note);
      return (
        <button
          type="button"
          onClick={() => {
            onReady(blurred);
          }}
        >
          Use this photo
        </button>
      );
    };
    const { uploadPhoto } = await page({
      start: { audience: "runners" },
      renderPhotoStep: step,
    });
    await userEvent.upload(addPhoto(), jpeg());
    expect(uploadPhoto).not.toHaveBeenCalled();
    expect(new Set(notes)).toStrictEqual(
      new Set(["This run is shared. Runners see the photo once it's checked."]),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Use this photo" }),
    );
    const sent = vi.mocked(uploadPhoto).mock.calls[0]?.[0].data;
    expect(sent?.get("entryId")).toBe("01ENTRY");
    expect(sent?.get("photo")).toHaveProperty("name", "blurred.jpg");
    expect(sent?.get("idempotencyKey")).toMatch(/^[\dA-Z]{26}$/u);
    expect(createObjectURL).toHaveBeenCalledWith(blurred);
  });
});

describe("while the photo is sent", () => {
  it("shows it last with no delete, holds the count, and takes no second photo", async () => {
    const { uploadPhoto, answers } = held();
    const { invalidate } = await page({
      start: { photoKeys: ["e/a"] },
      uploadPhoto,
    });
    expect(addPhoto()).not.toHaveAttribute("aria-busy");
    expect(fireEvent.click(addPhoto())).toBe(true);
    await userEvent.upload(addPhoto(), jpeg());

    expect(photos()).toStrictEqual(["/feed/photo/e/a", "blob:1"]);
    expect(screen.getAllByRole("button", { name: /Delete/u })).toHaveLength(1);
    expect(counted()).toContain("Photos, 1 of 4");
    expect(screen.getByText("Sending")).toBeVisible();
    expect(addPhoto()).toHaveAttribute("aria-busy", "true");
    // No picker opens, and a file that arrives anyway is not taken.
    expect(fireEvent.click(addPhoto())).toBe(false);
    fireEvent.change(addPhoto(), { target: { files: [jpeg()] } });
    expect(uploadPhoto).toHaveBeenCalledOnce();
    expect(createObjectURL).toHaveBeenCalledOnce();

    // The page's own list has it: drawn from there, once.
    invalidate.mockImplementation(() => {
      next.bring({ photoKeys: ["e/a", "e/new"] });
      return Promise.resolve();
    });
    await act(async () => {
      answers[0]?.resolve({ key: "e/new" });
      await Promise.resolve();
    });
    expect(photos()).toStrictEqual(["/feed/photo/e/a", "/feed/photo/e/new"]);
    expect(region()).toHaveTextContent(/^Photo added\.$/u);
    expect(counted()).toContain("Photos, 2 of 4");
    expect(addPhoto()).not.toHaveAttribute("aria-busy");
    expect(addPhoto()).toHaveFocus();
    expect(revokeObjectURL.mock.calls).toStrictEqual([["blob:1"]]);
  });

  it("draws it once while the page is still settling", async () => {
    const settled = Promise.withResolvers<undefined>();
    const { invalidate } = await page();
    invalidate.mockImplementation(() => {
      next.bring({ photoKeys: ["e/new"] });
      return settled.promise;
    });
    await userEvent.upload(addPhoto(), jpeg());
    expect(photos()).toStrictEqual(["/feed/photo/e/new"]);

    // And a second photo after it is drawn from its own bytes.
    await act(async () => {
      settled.resolve(undefined);
      await settled.promise;
    });
    const later = Promise.withResolvers<undefined>();
    invalidate.mockImplementation(() => later.promise);
    await userEvent.upload(addPhoto(), jpeg());
    expect(photos()).toStrictEqual(["/feed/photo/e/new"]);
  });

  it("keeps the preview in the row until the page's own list has the photo", async () => {
    await page({ start: { photoKeys: ["e/a"] } });
    await userEvent.upload(addPhoto(), jpeg());
    // Stored, and the page has loaded again, but not drawn what it read.
    await waitFor(() => {
      expect(region()).toHaveTextContent(/^Photo added\.$/u);
    });
    expect(addPhoto()).not.toHaveAttribute("aria-busy");
    expect(photos()).toStrictEqual(["/feed/photo/e/a", "blob:1"]);
    expect(band()).toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();

    act(() => {
      next.bring({ photoKeys: ["e/a", "e/new"] });
    });
    expect(photos()).toStrictEqual(["/feed/photo/e/a", "/feed/photo/e/new"]);
    expect(revokeObjectURL.mock.calls).toStrictEqual([["blob:1"]]);

    // Deleted later, its preview does not come back.
    act(() => {
      next.bring({ photoKeys: ["e/a"] });
    });
    expect(photos()).toStrictEqual(["/feed/photo/e/a"]);
  });

  it("draws the next photo while it goes, whatever the last was stored as", async () => {
    const { uploadPhoto, answers } = held();
    const { invalidate } = await page({ uploadPhoto });
    invalidate.mockImplementation(() => {
      next.bring({ photoKeys: ["e/new"] });
      return Promise.resolve();
    });
    await userEvent.upload(addPhoto(), jpeg());
    await act(async () => {
      answers[0]?.resolve({ key: "e/new" });
      await Promise.resolve();
    });
    await userEvent.upload(addPhoto(), jpeg());
    expect(photos()).toStrictEqual(["/feed/photo/e/new", "blob:2"]);
  });

  it("puts focus on the new photo's delete when it fills the run", async () => {
    const { invalidate } = await page({
      start: { photoKeys: ["e/a", "e/b", "e/c"] },
    });
    invalidate.mockImplementation(() => {
      next.bring({ photoKeys: ["e/a", "e/b", "e/c", "e/new"] });
      return Promise.resolve();
    });
    await userEvent.upload(addPhoto(), jpeg());
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Delete photo 4" }),
      ).toHaveFocus();
    });
  });

  it("stops the upload and says nothing once the runner leaves", async () => {
    const { uploadPhoto, answers } = held();
    const { invalidate, unmount } = await page({ uploadPhoto });
    await userEvent.upload(addPhoto(), jpeg());
    const signal = uploadPhoto.mock.calls[0]?.[0].signal;
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:1");
    answers[0]?.resolve({ key: "e/new" });
    await answers[0]?.promise;
    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe("when the photo did not upload", () => {
  const FAILED = "The photo didn't upload. Your run is as it was.";

  it("says so in the button's place, keeping the photo with no delete", async () => {
    await page({ uploadPhoto: DROPPED });
    await userEvent.upload(addPhoto(), jpeg());
    expect(band()).toHaveTextContent(`Photo not added${FAILED}`);
    await waitFor(() => {
      expect(region()).toHaveTextContent(`Photo not added. ${FAILED}`);
    });
    // Heard from the region while it says it, and not twice.
    expect(
      screen.getByText(FAILED, { selector: "[aria-hidden]" }),
    ).toBeVisible();
    expect(screen.queryByLabelText(/Add photo/u)).toBeNull();
    expect(photos()).toStrictEqual(["blob:1"]);
    expect(screen.queryByRole("button", { name: /Delete/u })).toBeNull();
    const again = screen.getByRole("button", { name: "Try again" });
    expect(again).toHaveClass(...BAND_PILL.split(" "), "target");
    expect(again).toHaveAccessibleDescription(FAILED);
    expect(again).toHaveFocus();
    expect(screen.getByRole("button", { name: "Remove it" })).toHaveClass(
      "underline",
      "target",
    );
  });

  it("sends the same photo under the same key, with no second blur", async () => {
    const { uploadPhoto, answers } = held();
    const step = vi.fn<PhotoStep>((...given) => keepAsPicked(...given));
    await page({ uploadPhoto, renderPhotoStep: step });
    await userEvent.upload(addPhoto(), jpeg());
    await act(async () => {
      answers[0]?.reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    const blurs = new Set(step.mock.calls.map(([file]) => file)).size;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(band()).toBeNull();
    expect(region()).toBeEmptyDOMElement();
    expect(addPhoto()).toHaveAttribute("aria-busy", "true");
    expect(addPhoto()).toHaveFocus();
    expect(new Set(step.mock.calls.map(([file]) => file)).size).toBe(blurs);
    const [first, second] = uploadPhoto.mock.calls.map(([{ data }]) => [
      data.get("idempotencyKey"),
      (data.get("photo") as File).name,
    ]);
    expect(second).toStrictEqual(first);
    expect(uploadPhoto.mock.calls[1]?.[0].signal.aborted).toBe(false);

    // A second failure is said again.
    await act(async () => {
      answers[1]?.reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(region()).toHaveTextContent(`Photo not added. ${FAILED}`);
    });
  });

  it("is heard from the band once the region says something else", async () => {
    await page({ start: { photoKeys: ["e/a"] }, uploadPhoto: DROPPED });
    await userEvent.upload(addPhoto(), jpeg());
    await waitFor(() => {
      expect(region()).toHaveTextContent(FAILED);
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Delete photo 1" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete photo" }));
    await waitFor(() => {
      expect(region()).toHaveTextContent(/^Photo deleted\.$/u);
    });
    expect(screen.getByText(FAILED, { ignore: "[aria-hidden]" })).toBeVisible();
  });

  it("drops it on Remove it, and gives Add photo back", async () => {
    await page({ uploadPhoto: DROPPED });
    await userEvent.upload(addPhoto(), jpeg());
    await userEvent.click(screen.getByRole("button", { name: "Remove it" }));
    expect(photos()).toStrictEqual([]);
    expect(band()).toBeNull();
    expect(region()).toBeEmptyDOMElement();
    expect(addPhoto()).toHaveFocus();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:1");
  });

  it("leaves a runner who has moved on where they are", async () => {
    const { uploadPhoto, answers } = held();
    await page({ uploadPhoto });
    await userEvent.upload(addPhoto(), jpeg());
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    act(() => {
      elsewhere.focus();
    });
    await act(async () => {
      answers[0]?.reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    expect(band()).toBeVisible();
    expect(elsewhere).toHaveFocus();
  });

  it("keeps the photo to send again when the server wants something first", async () => {
    await page({ uploadPhoto: unconfirmed });
    await userEvent.upload(addPhoto(), jpeg());
    expect(
      screen.getByRole("dialog", { name: "Confirm your email first" }),
    ).toBeVisible();
    expect(region()).toBeEmptyDOMElement();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });
});

describe("when the photo is turned away", () => {
  it.each(["day-limit", "held", "kit-full"] as const)(
    "says the server's own reason for %s, with nothing to press",
    async (reason) => {
      const { invalidate } = await page({
        start: { photoKeys: ["e/a"] },
        uploadPhoto: refusing("That's 50 photos today.", reason),
      });
      await userEvent.upload(addPhoto(), jpeg());
      expect(photos()).toStrictEqual(["/feed/photo/e/a"]);
      expect(band()).toHaveTextContent(
        "Photo not addedThat's 50 photos today.",
      );
      expect(region()).toHaveTextContent(
        "Photo not added. That's 50 photos today.",
      );
      const foot = band();
      if (foot === null) throw new Error("no band");
      expect(foot.querySelector("button, input")).toBeNull();
      expect(foot.parentElement).toHaveFocus();
      // From script only: Tab does not stop on it.
      expect(foot.parentElement).toHaveAttribute("tabindex", "-1");
      expect(screen.queryByLabelText(/Add photo/u)).toBeNull();
      expect(invalidate).not.toHaveBeenCalled();
    },
  );

  it.each(["type", "too-large", "unreadable"] as const)(
    "offers another file for %s, and never Try again",
    async (reason) => {
      const uploadPhoto = vi
        .fn<Upload>()
        .mockImplementationOnce(refusing("Not that one.", reason))
        .mockImplementation(() => Promise.withResolvers<Answer>().promise);
      await page({ uploadPhoto });
      await userEvent.upload(addPhoto(), jpeg());
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      const another = screen.getByLabelText("Pick another");
      expect(another).toHaveFocus();
      expect(another).toHaveAccessibleDescription("Not that one.");
      expect(another.closest("label")).toHaveClass(
        ...BAND_PILL.split(" "),
        "target",
        "has-[:focus-visible]:outline-2",
      );

      await userEvent.upload(another, jpeg());
      expect(band()).toBeNull();
      expect(uploadPhoto).toHaveBeenCalledTimes(2);
      expect(addPhoto()).toHaveFocus();
    },
  );

  it("says a wrong file before the blur, and takes the next one", async () => {
    const { uploadPhoto } = await page();
    fireEvent.change(addPhoto(), {
      target: { files: [new File(["x"], "kit.gif", { type: "image/gif" })] },
    });
    expect(region()).toHaveTextContent(
      "Photo not added. Photos must be JPG, PNG or WebP.",
    );
    expect(uploadPhoto).not.toHaveBeenCalled();
    const large = new File([new Uint8Array(maxPhotoBytes() + 1)], "kit.jpg", {
      type: "image/jpeg",
    });
    fireEvent.change(screen.getByLabelText("Pick another"), {
      target: { files: [large] },
    });
    expect(band()).toHaveTextContent("That photo is over 10 MB.");
  });

  it.each([[[]], [undefined]])(
    "does nothing when the picker is dismissed with %j",
    async (files) => {
      const { uploadPhoto } = await page();
      Object.defineProperty(addPhoto(), "files", { value: files });
      fireEvent.change(addPhoto());
      expect(band()).toBeNull();
      expect(uploadPhoto).not.toHaveBeenCalled();
    },
  );

  it("gives Add photo back once a photo is deleted", async () => {
    const { invalidate, onNoneLeft } = await page({
      start: { photoKeys: ["e/a"] },
      uploadPhoto: refusing("This kit is full.", "kit-full"),
    });
    invalidate.mockImplementation(() => {
      next.bring({ photoKeys: [] });
      return Promise.resolve();
    });
    await userEvent.upload(addPhoto(), jpeg());
    await userEvent.click(
      screen.getByRole("button", { name: "Delete photo 1" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete photo" }));
    await waitFor(() => {
      expect(onNoneLeft).toHaveBeenCalledOnce();
    });
    expect(addPhoto()).toBeInTheDocument();
    expect(band()).toBeNull();
    expect(region()).toHaveTextContent("Photo deleted.");
  });
});
