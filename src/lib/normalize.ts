/**
 * Identity normalization for brands and product names (D-26/D-30): the
 * create-if-missing dedup key and the autocomplete prefix key. Casefold, strip
 * optional diacritics, and fold everything that is not a letter or digit, in
 * any script (R-137), to single spaces.
 *
 * **Some marks are noise, some are accents, the rest are letters:**
 *
 * - **Invisible marks go everywhere.** Variation selectors and enclosing marks
 *   change how a glyph is drawn, never which letter it is.
 * - **Optional accents are folded.** Latin and Greek names are typed with and
 *   without them ("Björn", "Bjorn"). Hebrew points and Arabic harakat are
 *   reading aids most text omits, folded by code point range.
 * - **Anywhere else a mark is part of the letter.** Katakana's dakuten makes ズ
 *   a different letter from ス, and Cyrillic й is not и, so they are kept. That
 *   is also why ё is not folded to е; the splits this leaves are R-139.
 *
 * Then two folds `toLowerCase` does not do: ß is "ss", and final ς is σ.
 *
 * The strip happens between NFKD and NFC because only there are the accents
 * separate code points; the two together are NFKC.
 *
 * Stryker cannot mutate the mark-stripping regexes, so
 * `test/products/normalize.test.ts` stands in for those mutants by hand.
 */
export function normalizeIdentity(value: string): string {
  const folded = value
    // Strip symbol characters (™, ®, ©, emoji, …) before NFKD:
    // compatibility decomposition turns some into literal letters
    // ("™" -> "TM"), which would otherwise glue onto an adjacent word
    // instead of disappearing.
    .replaceAll(/\p{Symbol}/gu, " ")
    .normalize("NFKD")
    .replaceAll(/[\p{Variation_Selector}\p{Me}]/gu, "")
    .replaceAll(/([\p{Script=Latin}\p{Script=Greek}])\p{M}+/gu, "$1")
    // Hebrew points and Arabic harakat. The Hebrew block's U+05BE, U+05C0,
    // U+05C3 and U+05C6 are punctuation, not marks, and are left for the
    // tokenizer to turn into a space.
    .replaceAll(
      /[\u{591}-\u{5BD}\u{5BF}\u{5C1}\u{5C2}\u{5C4}\u{5C5}\u{5C7}\u{64B}-\u{65F}\u{670}]/gu,
      "",
    )
    .toLowerCase()
    .replaceAll("ß", "ss")
    .replaceAll("ς", "σ")
    .normalize("NFC");
  // A token is a run of letters and digits, with any marks still attached
  // to them. A mark only travels with the letter before it: a stray one is
  // not a letter and must not make a lone combining accent look like a name.
  const tokens = folded.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [];
  return tokens.join(" ");
}
