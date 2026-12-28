import { decodeHTML } from "entities";
import { Parser } from "htmlparser2";

import { PageFetchError } from "./bounds";

/**
 * Reading a page: the `<script>` payloads, the `<meta>` tags and the prose,
 * through a real HTML tokenizer.
 *
 * **Never a pattern over the markup**: `content=["']([^"']*)["']` cuts
 * `Men's WoolTech Half Tights` to `Men`. htmlparser2, because it runs in the
 * Worker and in the eval's Node script, where `HTMLRewriter` exists only in
 * the first.
 *
 * No rung wants a DOM, so none is built: one pass, three lists and a title.
 */

export interface ScriptBlock {
  readonly attribs: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface PageRead {
  /**
  Every script, with its attributes and its body exactly as written.
  */
  readonly scripts: readonly ScriptBlock[];
  /**
  Every meta tag's attributes, values decoded.
  */
  readonly metas: readonly Readonly<Record<string, string>>[];
  /**
   * Every text node outside a script or a style, decoded once and in
   * document order. Whole nodes, because a composition arrives as one
   * (measured) and splitting it is the one way to turn a fact into a
   * fragment.
   */
  readonly text: readonly string[];
  /**
   * The first `<title>`'s text, trimmed: the head's, since a page's own
   * title comes before any inline SVG's. Undefined for none or an empty one.
   */
  readonly title: string | undefined;
}

/**
 * The tags whose bodies are code rather than prose, and whether the body
 * is kept: a script is a payload a rung may read, a style is dropped.
 */
const KEEP_BODY_OF = new Map<string, boolean>([
  ["script", true],
  ["style", false],
]);

/**
 * How many tags may be open at once before a page is refused. The parser
 * keeps every unclosed tag open until an ancestor closes it, so it reads a
 * sloppy page deeper than a browser would: the deepest of the 22 eval
 * pages, read this way, is 31. 512 is far above any shop's page, and a
 * parse under it costs time in proportion to the page.
 */
export const MAX_OPEN_TAGS = 512;

export function readPage(html: string): PageRead {
  const scripts: ScriptBlock[] = [];
  const metas: Record<string, string>[] = [];
  const text: string[] = [];

  // The tokenizer hands text over in fragments — an entity ends one and
  // starts the next — so a node is accumulated until a tag closes it.
  let node = "";
  // The code block being read, or nothing while in prose. One variable for
  // both kinds, because the tokenizer guarantees the states are exclusive:
  // a script or style body is raw text, so no other tag opens or closes
  // until it ends. That is also why the close handler needs no tag name —
  // whatever closes while `code` is set is the code.
  let code:
    | undefined
    | { attribs: Record<string, string>; body: string; keep: boolean };

  // Tags open now. The parser reports a close for every tag it pops,
  // void ones included, so this follows its stack exactly.
  let open = 0;
  // The first <title> only: an inline SVG's later one is not the page's,
  // even when the page's own is empty.
  let title: string | undefined;
  let isTitleOpen = false;
  let wasTitleRead = false;

  const flush = (): void => {
    if (node !== "") text.push(node);
    node = "";
  };

  const parser = new Parser({
    onopentag(name, attribs) {
      open += 1;
      if (open > MAX_OPEN_TAGS) {
        throw new PageFetchError(
          `Page nests more than ${String(MAX_OPEN_TAGS)} tags`,
        );
      }
      flush();
      if (name === "meta") {
        metas.push(attribs);
      } else if (name === "title" && !wasTitleRead) {
        isTitleOpen = true;
      }
      const keep = KEEP_BODY_OF.get(name);
      if (keep !== undefined) code = { attribs, body: "", keep };
    },
    ontext(chunk) {
      if (code === undefined) {
        node += chunk;
      } else {
        code.body += chunk;
      }
    },
    onclosetag() {
      open -= 1;
      if (isTitleOpen) {
        title = node.trim() || undefined;
        isTitleOpen = false;
        wasTitleRead = true;
      }
      flush();
      if (code?.keep === true) {
        scripts.push({ attribs: code.attribs, body: code.body });
      }
      code = undefined;
    },
  });
  parser.write(html);
  parser.end();
  flush();

  return { scripts, metas, text, title };
}

/**
 * JSON out of a page, or nothing.
 *
 * Shared by the rungs that read embedded payloads. A malformed block is
 * skipped rather than fatal: pages routinely ship one broken script beside a
 * good one, and a throw here would lose the whole rung.
 */
export function parseJson(json: string): unknown {
  /**
   * **Equivalent mutant: emptying the catch changes nothing.** `catch {}`
   * falls off the end of the function, which is `undefined`, the value the
   * explicit return gives.
   *
   * A block pair, because `next-line` does not attach to a line opening with
   * `} catch`. **The `restore` must stay outside the function**: Stryker reads
   * directives from a node's *leading* comments, and one before a closing
   * brace leads no node, so the `disable` would run to the end of the file.
   */
  // Stryker disable BlockStatement
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed;
  } catch {
    return undefined;
  }
}
// Stryker restore BlockStatement

/**
 * A text node as a reader would see it: entities resolved, whitespace
 * collapsed.
 *
 * Real pages encode deeper than the tokenizer's one decode (`&amp;amp;`), so
 * this decodes `MAX_DECODE_PASSES` times. A fixed number, not "until it stops
 * changing" (SA-L04): a node can be built to change on every pass, and each
 * pass reads the whole node.
 *
 * Decoded, not stripped: the model is told to copy the page exactly.
 */
export function readableText(raw: string): string {
  let decoded = raw;
  for (let pass = 0; pass < MAX_DECODE_PASSES; pass += 1) {
    decoded = decodeHTML(decoded);
  }
  return decoded.replaceAll(/\s+/gu, " ").trim();
}

/**
 * How deep an entity is decoded: one more than the deepest the corpus
 * holds (three, on the rabbit page).
 */
export const MAX_DECODE_PASSES = 4;
