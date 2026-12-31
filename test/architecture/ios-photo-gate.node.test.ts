/**
 * **No unblurred photo is written to disk or sent** (design 423, PLAT-06).
 *
 * The compiler holds most of it: `OriginalPhoto` and `PhotoDraft` keep their
 * pixels to themselves, and only `DialedPlatform` can make a `BlurredPhoto`.
 * This holds what a type cannot, over every shipped Swift file:
 *
 * - `BlurredPhoto` is made in one place, where the blur is applied;
 * - one file turns pixels into a picture file;
 * - the photo folders write nothing, and log nothing;
 * - the camera and the detector are used in their adapters alone.
 *
 * In the `node` project because it reads the files from disk.
 *
 * Read as text: no Swift parser is installed here, and each rule looks for a
 * name.
 */
import { describe, expect, it } from "vitest";

import { IOS, swift, swiftFiles, type SourceFile } from "./ios-source";
import { withoutComments } from "./source-text";

const PLATFORM = `${IOS}/Packages/DialedPlatform/Sources/DialedPlatform/Photo`;
const ADAPTERS = `${IOS}/Packages/DialedAdapters/Sources/DialedAdapters/Photo`;
const DOMAIN = `${IOS}/Packages/DialedDomain/Sources/DialedDomain/Photo`;

interface Rule {
  readonly says: string;
  readonly finds: RegExp;
  /**
  The only files that may.
  */
  readonly allowed?: readonly string[];
  /**
  The only folders that may not; everywhere when it is left out.
  */
  readonly within?: readonly string[];
}

const RULES: readonly Rule[] = [
  {
    says: "makes a BlurredPhoto",
    finds: /\bBlurredPhoto(?:\.init)?\s*\(/u,
    allowed: [`${PLATFORM}/PhotoDraft.swift`],
  },
  {
    says: "turns pixels into a picture file",
    finds:
      /\b(?:jpegData|pngData|heicData|jpegRepresentation|pngRepresentation|heifRepresentation|heif10Representation|tiffRepresentation|writeJPEGRepresentation|writePNGRepresentation|writeHEIFRepresentation|CGImageDestination\w*|UIImageWriteToSavedPhotosAlbum|PHPhotoLibrary)\b/u,
    allowed: [`${ADAPTERS}/BlockRenderer.swift`],
  },
  {
    says: "writes or logs from the photo code",
    finds:
      /\b(?:FileManager|FileHandle|UserDefaults|URLSession|URLCache|NSCache|Logger|OSLog|os_log|print|debugPrint|dump|SentrySDK|UIPasteboard)\b|\.write\s*\(/u,
    within: [PLATFORM, ADAPTERS, DOMAIN],
  },
  {
    says: "reaches the camera or the face detector itself",
    finds: /\b(?:UIImagePickerController|AVCapture\w+|DetectFace\w+)\b/u,
    allowed: [
      `${ADAPTERS}/SystemCamera.swift`,
      `${ADAPTERS}/VisionFaceDetector.swift`,
    ],
  },
];

function isUnder(rule: Rule, { path }: SourceFile): boolean {
  return rule.allowed?.includes(path) === true
    ? false
    : (rule.within?.some((folder) => path.startsWith(`${folder}/`)) ?? true);
}

/**
Each line a rule refuses, as `path:line says`.
*/
function refused(files: readonly SourceFile[]): readonly string[] {
  return files.flatMap((file) => {
    const rules = RULES.filter((rule) => isUnder(rule, file));
    return withoutComments(file.text)
      .split("\n")
      .flatMap((line, index) =>
        rules
          .filter((rule) => rule.finds.test(line))
          .map((rule) => `${file.path}:${String(index + 1)} ${rule.says}`),
      );
  });
}

const shipped = swiftFiles(IOS).filter(
  ({ path }) =>
    !/\/Tests\/|^ios\/(?:AppTests|UITests)\//u.test(path) &&
    !path.endsWith("/Package.swift"),
);

/**
A photo file of `DialedPlatform`, without its comments.
*/
function code(name: string): string {
  const file = shipped.find(({ path }) => path === `${PLATFORM}/${name}`);
  return withoutComments(file?.text ?? "");
}

describe("the scan itself", () => {
  it.each([
    ["let photo = BlurredPhoto(jpeg: data, blur: .off)", "makes"],
    ["let photo = BlurredPhoto.init(jpeg: data, blur: .off)", "makes"],
    ["let data = image.jpegData(compressionQuality: 1)", "turns pixels"],
    ["CGImageDestinationFinalize(target)", "turns pixels"],
    ["let picker = UIImagePickerController()", "reaches the camera"],
  ])("refuses %s anywhere else", (line, says) => {
    const found = refused([swift(line, `${IOS}/App/Planted.swift`)]);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(`Planted.swift:1 ${says}`);
  });

  it.each([
    "try data.write(to: file)",
    "FileManager.default.createFile(atPath: path, contents: data)",
    "print(photo)",
  ])("refuses %s in the photo code, and leaves it elsewhere", (line) => {
    for (const folder of [PLATFORM, ADAPTERS, DOMAIN])
      expect(refused([swift(line, `${folder}/Planted.swift`)])).toHaveLength(1);
    expect(refused([swift(line, `${IOS}/App/Planted.swift`)])).toStrictEqual(
      [],
    );
  });

  it("leaves a type named, and a comment", () => {
    const text = "func send(_ photo: BlurredPhoto)\n// jpegData";
    expect(refused([swift(text, `${IOS}/App/Planted.swift`)])).toStrictEqual(
      [],
    );
  });
});

describe("the iOS app", () => {
  it("has the files the rules name, each doing what it is allowed", () => {
    const found = RULES.flatMap((rule) =>
      (rule.allowed ?? []).map((path) => {
        const file = shipped.find((candidate) => candidate.path === path);
        return file !== undefined && rule.finds.test(file.text);
      }),
    );
    expect(found).toStrictEqual(found.map(() => true));
    for (const folder of [PLATFORM, ADAPTERS, DOMAIN])
      expect(shipped.some(({ path }) => path.startsWith(folder))).toBe(true);
  });

  it("writes and sends no unblurred photo", () => {
    expect(refused(shipped)).toStrictEqual([]);
  });

  it("keeps an original's pixels out of reach", () => {
    expect(code("OriginalPhoto.swift")).toContain("  let contents: Contents");
    expect(code("OriginalPhoto.swift")).not.toMatch(/public (?:let|var)/u);
    expect(code("PhotoDraft.swift")).toContain("private let pixels: CGImage");
    expect(code("BlurredPhoto.swift")).not.toMatch(/public init/u);
  });
});
