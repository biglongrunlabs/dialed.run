import type { JSX } from "react";

import { MONO_CASED_CLASS } from "../../../ui";
import { STATUTORY_LINE } from "../rules/contracts";

/**
 * What "intimate" means, said to the operator under the reason (D-161 2). Not
 * `Mono`, whose xs step is uppercase: `normal-case` beside it loses, since
 * `.uppercase` comes later in the stylesheet.
 */
export function StatutoryLine(): JSX.Element {
  return (
    <p
      data-part="statutory-line"
      className={`m-0 ${MONO_CASED_CLASS.xs} text-muted`}
    >
      {STATUTORY_LINE}
    </p>
  );
}
