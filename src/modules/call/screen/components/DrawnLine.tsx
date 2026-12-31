import { Fragment } from "react";
import type { JSX, ReactNode } from "react";

import { Mono } from "../../../../ui";
import type { Line } from "../../evidence";
import { drawn, PART_MARK } from "../facts";

/**
 * A measured line of the Call, drawn one way and said another (D-150). Drawn,
 * it wraps only at its " · ", so each part holds together on one line. `Spoken`
 * takes one string and cannot hold the parts, so the two halves are written out
 * here the way it writes them.
 *
 * It sets no type of its own: the caller wraps it in a `Mono` step.
 */
export function DrawnLine({ line }: Readonly<{ line: Line }>): JSX.Element {
  const [first, ...rest] = drawn(line.shown);
  return (
    <>
      <span aria-hidden="true">
        <span className="whitespace-nowrap">{first}</span>
        {rest.map((part, index) => (
          <Fragment key={index}>
            {PART_MARK}
            <span className="whitespace-nowrap">{part}</span>
          </Fragment>
        ))}
      </span>
      <span className="sr-only normal-case">{line.said}</span>
    </>
  );
}

/**
 * Whether a node draws nothing, as `hour && <X />` does with no hour.
 */
function isEmpty(node: ReactNode): boolean {
  return (
    node === undefined ||
    node === null ||
    typeof node === "boolean" ||
    node === ""
  );
}

/**
 * The hour line over a Call ("TOMORROW · 6:15 AM · STEADY"). The effort and the
 * runner's clock are not on the result, so the screen takes the line as a node,
 * and draws nothing for a node that draws nothing.
 */
export function WhenLine({
  when,
}: Readonly<{ when: ReactNode }>): JSX.Element | undefined {
  if (isEmpty(when)) return undefined;
  return (
    <Mono step="xs" className="text-label">
      {when}
    </Mono>
  );
}
