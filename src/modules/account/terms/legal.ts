/**
 * The legal pages' texts: which exist, and whether each may be read.
 *
 * The text is the file in `docs/legal/`, bundled as a string and parsed on the
 * server, so page and file cannot differ and it never rides in the client
 * bundle. A text without the owner's published mark (`./legal-markdown`) reads
 * as absent and its route answers X1, so no draft reaches the public.
 */
import copyright from "../../../../docs/legal/copyright.md?raw";
import privacyPolicy from "../../../../docs/legal/privacy-policy.md?raw";
import terms from "../../../../docs/legal/terms.md?raw";
import { bellState, type BellState } from "../../notifications";
import { runsAwaitingVerdict } from "../../runs/awaiting";
import type { LegalSlug } from "../inputs";
import { parseLegalDoc, publishedText, type LegalDoc } from "./legal-markdown";

type Db = Parameters<typeof bellState>[0];

const LEGAL_TEXTS: Readonly<Record<LegalSlug, string>> = {
  privacy: privacyPolicy,
  terms,
  copyright,
};

/**
The text, parsed — or nothing, until the owner marks it published.
*/
export function legalDoc(
  slug: LegalSlug,
  texts: Readonly<Record<LegalSlug, string>> = LEGAL_TEXTS,
): LegalDoc | undefined {
  const text = publishedText(texts[slug]);
  return text === undefined ? undefined : parseLegalDoc(text);
}

export interface LegalPage {
  readonly doc: LegalDoc | undefined;
  readonly bellState: BellState | undefined;
}

/**
The bell's counts for a page anyone may open: `undefined` signed out.
*/
export async function readerBellState(
  db: Db,
  userId: string | undefined,
): Promise<BellState | undefined> {
  return userId === undefined
    ? undefined
    : bellState(db, userId, (limit) => runsAwaitingVerdict(db, userId, limit));
}

export async function legalPage(
  db: Db,
  slug: LegalSlug,
  userId: string | undefined,
  texts?: Readonly<Record<LegalSlug, string>>,
): Promise<LegalPage> {
  return {
    doc: legalDoc(slug, texts),
    bellState: await readerBellState(db, userId),
  };
}
