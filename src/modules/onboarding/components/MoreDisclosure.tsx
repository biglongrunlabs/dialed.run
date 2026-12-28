import type { JSX } from "react";
import { Icon, Spoken } from "../../../ui";

/**
 * "Everything else · N more": the fold O3 and P2.5 both use.
 *
 * **The label states the real remainder**, never a fixed number, and
 * nothing renders when nothing is hidden: a disclosure over an empty set
 * is a control that lies.
 *
 * It sits after the rows, so opening the fold puts them above it. Open,
 * it reads "Fewer"; `aria-expanded` still carries the state.
 */
export function MoreDisclosure({
  remaining,
  expanded,
  onToggle,
}: Readonly<{
  remaining: number;
  expanded: boolean;
  onToggle: () => void;
}>): JSX.Element | undefined {
  if (remaining === 0) return undefined;
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className="target inline-flex cursor-pointer items-center gap-1 self-start border-none bg-transparent p-0 text-small text-ink underline underline-offset-4"
    >
      {/* The dot is drawn, the comma said (#1639 A9). */}
      {expanded ? (
        "Fewer"
      ) : (
        <Spoken
          shown={`Everything else · ${String(remaining)} more`}
          said={`Everything else, ${String(remaining)} more`}
        />
      )}
      <Icon
        name="forward"
        size={16}
        className={expanded ? "rotate-90" : "rotate-0"}
      />
    </button>
  );
}
