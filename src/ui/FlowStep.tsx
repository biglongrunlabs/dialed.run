import { useEffect, useState } from "react";
import type { JSX, ReactNode } from "react";

export type FlowDirection = "forward" | "back";

/**
 * How this step was arrived at. `entering`, from outside the flow, carries no
 * class: the router's `rise` is that move, and a slide too would be two moves
 * on one navigation.
 */
type FlowArrival = FlowDirection | "entering";

/**
 * Forward unless the step number went down; the same step again (`/runs/new`
 * -> `/runs/manual`) is forward. The caller answers "no previous step".
 */
export function directionBetween(
  previous: number,
  step: number,
): FlowDirection {
  return step < previous ? "back" : "forward";
}

const STEP_CLASS: Readonly<Record<FlowArrival, string | undefined>> = {
  forward: "flow-step-forward",
  back: "flow-step-back",
  // The router's `rise` is the arrival. Nothing to add.
  entering: undefined,
};

/**
 * The log flow's screens in order: intake, attach the kit, the verdict. Only
 * the order of the numbers means anything.
 */
export const LOG_FLOW = { intake: 1, attach: 2, verdict: 3 } as const;

/**
 * The last step this browser rendered. Module scope because the steps are
 * separate routes; an object because lint bars assigning a module variable
 * inside a function.
 *
 * Written only from an effect, which never runs on the server, so no request
 * sees another's step and SSR always renders `entering`.
 *
 * Cleared when the flow is left, or the next `+ Log` would slide in backwards.
 * In a step change the new step has already read this when the old one's
 * cleanup runs, and a step clears the record only while it is still its own.
 */
// `| undefined` explicitly: `exactOptionalPropertyTypes` distinguishes an
// absent field from one holding `undefined`, and clearing writes the value.
const flow: { lastStep?: number | undefined } = {};

/**
 * One step of the log flow (A1 -> A2 -> A3), entering from the edge it
 * came from — or, on the way in from the bar, not moving at all, because
 * the router's `rise` is the arrival.
 *
 * Only the entering half of the step's own move exists; the reason is in
 * `motion.css` beside the keyframes.
 */
export function FlowStep({
  step,
  children,
}: Readonly<{
  /**
   * Where this screen sits in the flow: 1 intake, 2 attach, 3 verdict.
   * Compared against the last step rendered, so the numbers only have to
   * be ordered, not contiguous.
   */
  step: number;
  children: ReactNode;
}>): JSX.Element {
  // Read once, at mount. This step's own effect overwrites the record, so a
  // recompute on a later render would turn `entering` into `forward` and slide
  // the step mid-use. On a fresh document the server and the first client
  // render both see an empty record, so hydration agrees.
  const [arrival] = useState<FlowArrival>(() => {
    const previous = flow.lastStep;
    return previous === undefined
      ? "entering"
      : directionBetween(previous, step);
  });

  useEffect(() => {
    flow.lastStep = step;
    return () => {
      if (flow.lastStep === step) flow.lastStep = undefined;
    };
  }, [step]);

  return (
    <div className={STEP_CLASS[arrival]} data-flow-direction={arrival}>
      {children}
    </div>
  );
}
