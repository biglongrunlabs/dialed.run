/**
 * `/open-source`'s groups and notices, read on the server from two bundled
 * files, so neither rides in the client bundle. `scripts/open-source-list.ts`
 * writes the list at every build.
 *
 * The list is ours but still parsed: a project link that is not `https://`
 * would otherwise reach an `href`.
 */
import { z } from "zod";

import notices from "../../../../docs/legal/third-party-notices.md?raw";
import type { BellState } from "../../notifications";
import { readerBellState } from "./legal";
import { headingId, parseLegalDoc, type LegalDoc } from "./legal-markdown";
import listSource from "../open-source-list.json?raw";
import type { LicenceGroup } from "./open-source-search";

type Db = Parameters<typeof readerBellState>[0];

const pieceSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1).optional(),
  licence: z.string().min(1),
  copyright: z.string().min(1).optional(),
  project: z.string().startsWith("https://").optional(),
  notice: z.string().min(1).optional(),
  text: z.string().min(1).optional(),
});

const listSchema = z.object({
  type: z.array(pieceSchema),
  packages: z.array(pieceSchema),
  tools: z.array(pieceSchema),
  licences: z.record(z.string(), z.string()),
});

export type OpenSourceList = z.infer<typeof listSchema>;
type Piece = z.infer<typeof pieceSchema>;

export function openSourceList(source: string = listSource): OpenSourceList {
  return listSchema.parse(JSON.parse(source));
}

/**
 * A licence's short name: in the contents, in "Read the MIT licence" and
 * in the section's id. The SPDX id, where it reads well; the board's
 * words where it does not.
 */
const LICENCE_NAMES: Readonly<Record<string, string>> = {
  "Apache-2.0": "Apache 2.0",
  "CC-BY-4.0": "CC BY 4.0",
  "OFL-1.1": "SIL Open Font License 1.1",
};

/**
 * A licence's full name, as it reads after "Projects under the": SPDX's name
 * in a plainer form where that has a quoted variant or a "The", or the FIT
 * SDK's agreement title.
 */
const LICENCE_FULL_NAMES: Readonly<Record<string, string>> = {
  "@garmin/fitsdk licence": "FIT Protocol License Agreement",
  "Apache-2.0": "Apache License 2.0",
  "BlueOak-1.0.0": "Blue Oak Model License 1.0.0",
  "BSD-2-Clause": "BSD 2-Clause License",
  "BSD-3-Clause": "BSD 3-Clause License",
  ISC: "ISC License",
  MIT: "MIT License",
  "MPL-2.0": "Mozilla Public License 2.0",
  "OFL-1.1": "SIL Open Font License 1.1",
  Unlicense: "Unlicense",
};

/**
 * A licence group's h2 (R61·331): there is no separate "Projects"
 * heading, so the group's own says what its rows are. A licence the table
 * does not name yet reads by its short name, "the {name} license".
 */
function projectsUnder(licence: string, name: string): string {
  const fullName = LICENCE_FULL_NAMES[licence] ?? `${name} license`;
  return `Projects under the ${fullName}`;
}

function groupsOf(
  pieces: readonly Piece[],
  licences: Readonly<Record<string, string>>,
  kind: LicenceGroup["kind"],
): LicenceGroup[] {
  const byLicence = new Map<string, Piece[]>();
  for (const piece of pieces) {
    byLicence.set(piece.licence, [
      ...(byLicence.get(piece.licence) ?? []),
      piece,
    ]);
  }
  return [...byLicence].map(([licence, members]) => {
    const name = LICENCE_NAMES[licence] ?? licence;
    return {
      id: headingId(name),
      name,
      heading: projectsUnder(licence, name),
      kind,
      text: licences[licence],
      pieces: members,
    };
  });
}

/**
 * The page's groups: the type first, then the packages' licences, largest
 * first.
 */
export function licenceGroups(list: OpenSourceList): readonly LicenceGroup[] {
  const packages = groupsOf(list.packages, list.licences, "licence").toSorted(
    (a, b) => b.pieces.length - a.pieces.length || a.name.localeCompare(b.name),
  );
  return [...groupsOf(list.type, list.licences, "type"), ...packages];
}

export function toolsGroup(list: OpenSourceList): LicenceGroup {
  return {
    id: "tools-we-build-with",
    name: "Tools we build with",
    heading: "Tools we build with",
    kind: "tools",
    text: undefined,
    pieces: list.tools,
  };
}

export interface OpenSourcePage {
  readonly groups: readonly LicenceGroup[];
  readonly tools: LicenceGroup;
  readonly notices: LegalDoc;
  readonly bellState: BellState | undefined;
}

export async function openSourcePage(
  db: Db,
  userId: string | undefined,
  source: { readonly list?: string; readonly notices?: string } = {},
): Promise<OpenSourcePage> {
  const list = openSourceList(source.list);
  return {
    groups: licenceGroups(list),
    tools: toolsGroup(list),
    notices: parseLegalDoc(source.notices ?? notices),
    bellState: await readerBellState(db, userId),
  };
}
