import { Fragment } from "react";
import type { JSX } from "react";

import { Spoken } from "./Spoken";

const PATH_STEP = " › ";

/**
 * A sentence that may hold a path, "Settings › Privacy", drawn as written and
 * said with "then" between the steps: a reader says "›" by its glyph name or
 * not at all.
 */
export function PathWords({ text }: Readonly<{ text: string }>): JSX.Element {
  return (
    <>
      {text.split(PATH_STEP).map((step, index) => (
        <Fragment key={index}>
          {index === 0 ? undefined : (
            <Spoken shown={PATH_STEP} said=", then " />
          )}
          {step}
        </Fragment>
      ))}
    </>
  );
}
