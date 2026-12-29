/**
 * The glyphs a screen draws for the eye and never says (#1126): the dot
 * between two facts, a path's step, a fold's mark and a tick. The source
 * scan (`drawn-glyphs`) and the transcripts' (`transcripts-heard`) read
 * the one list.
 */
export const DRAWN_GLYPH = /[·›▾✓]/u;
