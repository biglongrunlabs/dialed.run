const WORDMARK_CLASS = "inline-flex items-baseline font-display lowercase";

/**
 * The [dialed.run] lockup, lowercase always, including at the start of a
 * sentence. Every bar draws the pink brackets. `isDeskMark` is the Desk's
 * `[dialed]`, heard the same as the rest.
 */
export function Wordmark({
  className,
  isDeskMark = false,
}: Readonly<{
  className?: string | undefined;
  isDeskMark?: boolean | undefined;
}>) {
  return (
    <span
      className={className ? `${WORDMARK_CLASS} ${className}` : WORDMARK_CLASS}
    >
      {/* The brackets are drawn, not said (plan 161, owner 2026-11-03):
          VoiceOver reads "dialed.run", not "left bracket dialed". */}
      <span aria-hidden="true" className="text-cold-text">
        [
      </span>
      <span aria-hidden="true">dialed</span>
      {/* T1's `--muted`, not the brand board's #8B8B93: that is the dark
          column's value, and on paper it would lose contrast. The contract
          outranks the board. */}
      {isDeskMark ? undefined : (
        <span aria-hidden="true" className="text-muted">
          .run
        </span>
      )}
      <span aria-hidden="true" className="text-cold-text">
        ]
      </span>
      {/* Said once, as one word, since a screen reader hears the coloured
          halves as two pieces. Last, so the drawn lockup's text stays
          contiguous. */}
      <span className="sr-only">dialed.run</span>
    </span>
  );
}
