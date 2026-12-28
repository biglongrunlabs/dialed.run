/**
 * The parts of `/open-source` that run in the browser. Nothing here may import
 * the list (`./open-source`, server only), or the bundle would carry it.
 */

export interface OpenSourcePiece {
  readonly name: string;
  /**
  The licence's id; a tool's row prints it, a group's heading names the rest.
  */
  readonly licence?: string | undefined;
  /**
  The shipped version; a typeface has none on record.
  */
  readonly version?: string | undefined;
  /**
  Who holds the copyright, as its licence file says it; printed after ©.
  */
  readonly copyright?: string | undefined;
  readonly project?: string | undefined;
  /**
  An Apache NOTICE file, which the licence asks be passed on with it.
  */
  readonly notice?: string | undefined;
  /**
  Its own licence text, where it says something its group's does not.
  */
  readonly text?: string | undefined;
}

interface GroupLabels {
  /**
  The licence's short name, as the contents and its controls say it: "MIT",
  "Apache 2.0".
  */
  readonly name: string;
  /**
  The section's h2: "Projects under the MIT License".
  */
  readonly heading: string;
}

export interface LicenceGroup extends GroupLabels {
  readonly id: string;
  /**
   * `type` is the typefaces; `tools` build the app and do not ship in it, so
   * each row names its own licence.
   */
  readonly kind: "type" | "licence" | "tools";
  /**
  The licence's words, printed once for the group.
  */
  readonly text: string | undefined;
  readonly pieces: readonly OpenSourcePiece[];
}

export const COLLAPSED_ROWS = 3;

/**
 * The groups a search leaves: each holding only the pieces whose **name**
 * contains what was typed, ignoring case and the spaces around it, and
 * none left empty. A blank search leaves every group whole.
 */
export function matchingGroups(
  groups: readonly LicenceGroup[],
  query: string,
): readonly LicenceGroup[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") return groups;
  return groups.flatMap((group) => {
    const pieces = group.pieces.filter((piece) =>
      piece.name.toLowerCase().includes(wanted),
    );
    return pieces.length === 0 ? [] : { ...group, pieces };
  });
}

export function pieceCount(groups: readonly LicenceGroup[]): number {
  return groups.reduce((total, group) => total + group.pieces.length, 0);
}

/**
 * The control that opens a group's licence text: "Read the MIT license" —
 * or, where the name already says licence ("SIL Open Font License 1.1"),
 * "Read the license text", as the board has it for the type.
 */
export function readLabel(group: LicenceGroup): string {
  return /licen[cs]e/iu.test(group.name)
    ? "Read the license text"
    : `Read the ${group.name} license`;
}

/**
 * The third-party notices a search leaves, matched as `matchingGroups` does
 * but against all its words, not a name.
 */
export function matchingNotices<Notice>(
  notices: readonly Notice[],
  query: string,
  wordsOf: (notice: Notice) => string,
): readonly Notice[] {
  const wanted = query.trim().toLowerCase();
  return notices.filter((notice) =>
    wordsOf(notice).toLowerCase().includes(wanted),
  );
}
