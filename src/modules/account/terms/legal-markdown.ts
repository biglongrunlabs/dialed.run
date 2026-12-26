/**
 * The legal texts' markdown, read into the blocks a reading page renders.
 *
 * A closed set: anything the page cannot draw throws, naming the node type
 * (emphasis, an image, a code block, a fourth heading level, a nested list).
 * The test that parses every file in `docs/legal/` then fails, rather than
 * the page getting something it cannot draw.
 *
 * The parse runs on the server only: the blocks reach the page, never the
 * text or the library. The helpers that read parsed blocks also run in the
 * browser.
 */
import type {
  BlockContent,
  DefinitionContent,
  ListItem,
  Node,
  PhrasingContent,
  RootContent,
  TableRow,
} from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTable } from "micromark-extension-gfm-table";

export type Inline =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "strong"; readonly children: readonly Inline[] }
  | { readonly kind: "code"; readonly text: string }
  | {
      readonly kind: "link";
      readonly href: string;
      readonly children: readonly Inline[];
    };

export type Block =
  | {
      readonly kind: "section";
      readonly id: string;
      readonly inlines: readonly Inline[];
    }
  | { readonly kind: "subheading"; readonly inlines: readonly Inline[] }
  | { readonly kind: "paragraph"; readonly inlines: readonly Inline[] }
  | { readonly kind: "quote"; readonly inlines: readonly Inline[] }
  | { readonly kind: "list"; readonly items: readonly (readonly Inline[])[] }
  | {
      readonly kind: "numbered";
      readonly start: number;
      readonly items: readonly (readonly Inline[])[];
    }
  | {
      readonly kind: "table";
      readonly head: readonly (readonly Inline[])[];
      readonly rows: readonly (readonly (readonly Inline[])[])[];
    };

export interface LegalDoc {
  readonly title: string;
  readonly blocks: readonly Block[];
  readonly contents: readonly { readonly id: string; readonly title: string }[];
}

/**
 * A heading's id, the way GitHub makes one, so an in-page link written
 * against the rendered file (`[Your choices](#your-choices)`) lands here
 * too: lowercase, punctuation but `-` and `_` dropped, and **each** space a
 * hyphen — `Opt-in  twice` is `opt-in--twice`, as GitHub has it.
 */
export function headingId(title: string): string {
  return title
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replaceAll(/\s/gu, "-");
}

/**
 * GitHub's ids for a whole text: a taken id gets the first free of `-1`,
 * `-2`, …. Every heading counts, the title and `###` included, though only
 * `##` shows its id here.
 */
function headingIds(): (title: string) => string {
  const taken = new Set<string>();
  return (title) => {
    const base = headingId(title);
    let id = base;
    let suffix = 0;
    while (taken.has(id)) {
      suffix += 1;
      id = `${base}-${String(suffix)}`;
    }
    taken.add(id);
    return id;
  };
}

function unsupported(node: Node): never {
  throw new Error(
    `a legal text cannot use ${node.type}: the page does not draw it`,
  );
}

/**
 * A soft line break inside a paragraph is a space, as a browser would
 * read it; the text keeps no trace of where the source wrapped. (The
 * parser has already dropped the spaces either side of the break.)
 */
function unwrapped(text: string): string {
  return text.replaceAll("\n", " ");
}

function inlinesOf(nodes: readonly PhrasingContent[]): Inline[] {
  return nodes.map((node) => inlineOf(node));
}

function inlineOf(node: PhrasingContent): Inline {
  switch (node.type) {
    case "text": {
      return { kind: "text", text: unwrapped(node.value) };
    }
    case "strong": {
      return { kind: "strong", children: inlinesOf(node.children) };
    }
    case "inlineCode": {
      return { kind: "code", text: node.value };
    }
    case "link": {
      return {
        kind: "link",
        href: node.url,
        children: inlinesOf(node.children),
      };
    }
    default: {
      return unsupported(node);
    }
  }
}

/**
 * What a list item or a quote holds when the page can draw it: exactly
 * one paragraph. Two paragraphs, a nested list or a code block inside one
 * is refused.
 */
function onlyParagraph(
  parent: Node,
  children: readonly (BlockContent | DefinitionContent)[],
): Inline[] {
  const [first, ...rest] = children;
  if (first?.type !== "paragraph" || rest.length > 0) unsupported(parent);
  return inlinesOf(first.children);
}

function itemsOf(items: readonly ListItem[]): Inline[][] {
  return items.map((item) => onlyParagraph(item, item.children));
}

function cellsOf(row: TableRow): Inline[][] {
  return row.children.map((cell) => inlinesOf(cell.children));
}

/**
 * The `#` heading, which is the page's title rather than one of its blocks.
 */
interface Title {
  readonly kind: "title";
  readonly inlines: readonly Inline[];
}

function blockOf(
  node: RootContent,
  idOf: (title: string) => string,
): Block | Title {
  switch (node.type) {
    case "heading": {
      const inlines = inlinesOf(node.children);
      // Taken by every heading, in order, so the ids match GitHub's.
      const id = idOf(plainText(inlines));
      if (node.depth === 1) return { kind: "title", inlines };
      if (node.depth === 2) return { kind: "section", id, inlines };
      if (node.depth === 3) return { kind: "subheading", inlines };
      return unsupported(node);
    }
    case "paragraph": {
      return { kind: "paragraph", inlines: inlinesOf(node.children) };
    }
    case "blockquote": {
      return { kind: "quote", inlines: onlyParagraph(node, node.children) };
    }
    case "list": {
      const items = itemsOf(node.children);
      return node.ordered === true
        ? { kind: "numbered", start: node.start ?? 1, items }
        : { kind: "list", items };
    }
    case "table": {
      // A GFM table always has its head row (without one, micromark
      // reads the lines as a paragraph), so the first row is the head.
      return {
        kind: "table",
        head: node.children.slice(0, 1).flatMap((row) => cellsOf(row)),
        rows: node.children.slice(1).map((row) => cellsOf(row)),
      };
    }
    default: {
      return unsupported(node);
    }
  }
}

/**
 * The whole text. One with no `#` title is refused, and so is a second title,
 * which the page has nowhere to put.
 */
export function parseLegalDoc(text: string): LegalDoc {
  const tree = fromMarkdown(text, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  });
  let title: string | undefined;
  const blocks: Block[] = [];
  const idOf = headingIds();
  for (const node of tree.children) {
    const block = blockOf(node, idOf);
    if (block.kind !== "title") {
      blocks.push(block);
    } else if (title === undefined) {
      title = plainText(block.inlines);
    } else {
      unsupported(node);
    }
  }
  if (title === undefined) throw new Error("a legal text needs a # title");
  return {
    title,
    blocks,
    contents: blocks.flatMap((block) =>
      block.kind === "section"
        ? { id: block.id, title: plainText(block.inlines) }
        : [],
    ),
  };
}

export function plainText(inlines: readonly Inline[]): string {
  return inlines
    .map((inline) =>
      inline.kind === "text" || inline.kind === "code"
        ? inline.text
        : plainText(inline.children),
    )
    .join("");
}

export type BodyBlock = Exclude<Block, { kind: "section" }>;

export interface Section {
  readonly id: string;
  readonly heading: readonly Inline[];
  readonly blocks: readonly BodyBlock[];
}

/**
 * Splits a text at its H2s, so "Back to contents" can close a section. The
 * pages call it in the browser, so it must not reach the parser: the parser's
 * packages are side-effect free, and the bundle drops them while nothing the
 * browser calls uses them.
 */
export function sectionsOf(blocks: readonly Block[]): {
  readonly preamble: readonly BodyBlock[];
  readonly sections: readonly Section[];
} {
  const preamble: BodyBlock[] = [];
  const sections: {
    id: string;
    heading: readonly Inline[];
    blocks: BodyBlock[];
  }[] = [];
  for (const block of blocks) {
    if (block.kind === "section") {
      sections.push({ id: block.id, heading: block.inlines, blocks: [] });
    } else {
      (sections.at(-1)?.blocks ?? preamble).push(block);
    }
  }
  return { preamble, sections };
}

type Quote = Extract<BodyBlock, { kind: "quote" }>;

/**
 * The texts open with a block quote whose first words are a bold
 * "DRAFT: …" — the banner the owner removes on publishing.
 */
function isDraftBanner(block: BodyBlock): block is Quote {
  // A quote always holds one paragraph, so it has a first inline; any
  // other block has no lead to read.
  const lead = block.kind === "quote" ? block.inlines[0] : undefined;
  return lead?.kind === "strong" && /^DRAFT\b/u.test(plainText(lead.children));
}

/**
 * Takes the draft banner out of the preamble: the page draws it as its own
 * notice.
 */
export function draftBannerOf(preamble: readonly BodyBlock[]): {
  readonly provenance: readonly Inline[] | undefined;
  readonly rest: readonly BodyBlock[];
} {
  const draft = preamble.find((block) => isDraftBanner(block));
  if (draft === undefined) return { provenance: undefined, rest: preamble };
  return {
    provenance: withoutLeadingSpace(draft.inlines.slice(1)),
    rest: preamble.filter((block) => block !== draft),
  };
}

function withoutLeadingSpace(inlines: readonly Inline[]): readonly Inline[] {
  const [first, ...rest] = inlines;
  return first?.kind === "text"
    ? [{ kind: "text", text: first.text.trimStart() }, ...rest]
    : inlines;
}

/**
A section as one plain string, for `/open-source`'s search.
*/
export function sectionText(section: Section): string {
  return [
    section.heading,
    ...section.blocks.flatMap((block) => blockInlines(block)),
  ]
    .map((inlines) => plainText(inlines))
    .join(" ");
}

function blockInlines(block: BodyBlock): readonly (readonly Inline[])[] {
  switch (block.kind) {
    case "list":
    case "numbered": {
      return block.items;
    }
    case "table": {
      return [...block.head, ...block.rows.flat()];
    }
    default: {
      return [block.inlines];
    }
  }
}

/**
 * The owner's word that a text is final: front matter at the very top of the
 * file, opening with `published: true`. The terms may add what changed in
 * this version, which the prompt shows:
 *
 *     ---
 *     published: true
 *     changed:
 *       - Photos that show where someone lives are removed.
 *     ---
 *
 * A positive mark, so nothing is published until somebody says so. Any other
 * line refuses the whole text: a typo can only keep a text off the page.
 */
const FENCE = "---";

const PUBLISHED_LINE = "published: true";
const CHANGED_LINE = "changed:";
const CHANGED_ITEM = /^ {2}- (\S.*)/u;

interface FrontMatter {
  readonly body: string;
  readonly changed: readonly string[];
}

/**
 * A published text's front matter, or `undefined` for a text that is not
 * marked published: no front matter, one not opening with the mark, or one
 * holding a line it does not know.
 */
function publishedFrontMatter(text: string): FrontMatter | undefined {
  const lines = text.split("\n");
  const end = lines.indexOf(FENCE, 1);
  if (end === -1 || lines[0] !== FENCE) return undefined;
  const [first, listHead, ...items] = lines.slice(1, end);
  if (first !== PUBLISHED_LINE) return undefined;
  if (listHead !== undefined && listHead !== CHANGED_LINE) return undefined;
  const changed = items.map((line) => CHANGED_ITEM.exec(line)?.[1]);
  return isEveryLineKnown(changed)
    ? { body: lines.slice(end + 1).join("\n"), changed }
    : undefined;
}

function isEveryLineKnown(
  items: readonly (string | undefined)[],
): items is readonly string[] {
  return !items.includes(undefined);
}

const COMMENT_OPEN = "<!--";
const COMMENT_CLOSE = "-->";

/**
 * A text without its notes-to-self comments, which the page never shows.
 *
 * Until none is left, not once: taking a comment out can bring the halves of
 * another together, and a single pass would leave that one in. An unclosed
 * comment runs to the end of the text, as in a browser.
 */
export function withoutSourceComments(text: string): string {
  let shown = text;
  for (;;) {
    const open = shown.indexOf(COMMENT_OPEN);
    if (open === -1) return shown;
    const close = shown.indexOf(COMMENT_CLOSE, open + COMMENT_OPEN.length);
    const rest = close === -1 ? "" : shown.slice(close + COMMENT_CLOSE.length);
    shown = shown.slice(0, open) + rest;
  }
}

/**
 * The text a page may show: everything after the front matter, with the
 * source's comments dropped — or nothing, for a text not marked published.
 */
export function publishedText(text: string): string | undefined {
  const body = publishedFrontMatter(text)?.body;
  return body === undefined ? undefined : withoutSourceComments(body);
}

/**
 * The terms' WHAT CHANGED lines; none for a text with no summary or not
 * published.
 */
export function changeSummaryOf(text: string): readonly string[] {
  return publishedFrontMatter(text)?.changed ?? [];
}
