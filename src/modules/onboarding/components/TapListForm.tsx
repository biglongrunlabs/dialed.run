import { counted } from "../../../lib/counted";
import type { JSX } from "react";
import { useState } from "react";

import { tapListSelectionSchema } from "../../../lib/contracts";
import type { TapListSelection } from "../../../lib/contracts";
import { saidGarmentWords } from "../../../lib/garment-words";
import { toggledIn } from "../../../lib/toggled-in";
import {
  INK_HOVER_CLASS,
  FieldMessage,
  FormFailureBand,
  FormStatus,
  Mono,
  Spoken,
  SubmitButton,
  useFormSubmit,
  useIdempotencyKey,
} from "../../../ui";
import type { FieldProps } from "../../../ui";
import type { TapListEntry } from "../../closet";
import { MoreDisclosure } from "./MoreDisclosure";

/**
 * How many taps before the screen says the closet is worth something.
 *
 * Three, the owner's answer (2026-12-24), so setup says what How it
 * works and the empty closet say. Design round 6 drew six, and the rest of
 * its rule holds: *"'Enough to start' appears at six and is advice, not a
 * gate."* Both halves are behaviour — the words appear at three, and
 * nothing about the submit changes there, because Next is live from the
 * first tap.
 */
const ENOUGH_TO_START = 3;

/**
What the status region says when a tap reaches three: the drawn words, as a sentence.
*/
const ENOUGH_SAID = "Enough to start.";

/**
Whether going from `before` ticked to `after` is the tap that reaches three.
*/
function isCrossingEnough(before: number, after: number): boolean {
  return before < ENOUGH_TO_START && after >= ENOUGH_TO_START;
}

/**
 * A tapped row is ink, never a hue: pink, teal and grey mean cold, dialed
 * and warm everywhere (§AB), and `tap-list-form.dom.test.tsx` asserts both
 * states.
 *
 * **Both carry a 1px border**, so a tapped chip keeps its width and its
 * neighbours do not move under the finger.
 */
const CHIP_ON = `target relative flex items-center justify-center rounded-pill border border-ink bg-ink px-3 py-2 text-ground has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink ${INK_HOVER_CLASS}`;
const CHIP_OFF =
  "target relative flex items-center justify-center rounded-pill border border-hairline px-3 py-2 text-quiet has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink";

/**
 * Screen O3, "tap what you own" (design §AA).
 *
 * - **One list, never filtered.** The rows arrive in band order; the
 *   screen only folds them, and the disclosure states the real remainder.
 * - **Nothing arrives ticked.** There is deliberately no prop for a
 *   starting selection.
 * - **Next is never disabled**: that drops focus and stops announcing
 *   (§Forms & failure). A zero-tap Next gets `tapListSelectionSchema`'s
 *   message, which names the way out.
 *
 * No `FormErrorSummary`: it needs two field errors, and this form has one
 * field.
 */
export function TapListForm({
  entries,
  fold,
  saveTapList,
  onSaved,
  onSkip,
}: Readonly<{
  /**
   * The whole list, already in the runner's band order. Ordered
   * server-side (`tapListFor`), because a component that reached
   * `modules/closet` by value would drag `db/schema` into the client
   * bundle.
   */
  entries: readonly TapListEntry[];
  fold: number;
  saveTapList: (input: { data: TapListSelection }) => Promise<unknown>;
  /**
  Where it goes once saved, returning the navigation so Save keeps working until the page has gone (#1254).
  */
  onSaved: () => void | Promise<void>;
  /**
   * Skip writes nothing: it is not a submit with an empty payload.
   */
  onSkip: () => void;
}>): JSX.Element {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState(false);
  // One key, never rotated: a second Next before the page has gone
  // answers the pieces the first made rather than adding them again.
  const { idempotencyKey } = useIdempotencyKey();

  const hidden = entries.slice(fold);
  const shown = expanded ? entries : entries.slice(0, fold);

  const form = useFormSubmit({
    carry: "page",
    schema: tapListSelectionSchema(),
    action: (values) => saveTapList({ data: values }),
    onSuccess: onSaved,
    successMessage: "Closet started.",
  });

  return (
    <form
      method="post"
      ref={form.formRef}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit({ keys: [...ticked], idempotencyKey });
      }}
    >
      <FormStatus>{form.status}</FormStatus>

      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="mb-2 p-0 text-label">
          <Mono step="sm">
            {/* The dot is drawn, the comma said (#1639 A9). */}
            <Spoken
              shown="Common in your climate · tap to add"
              said="Common in your climate, tap to add"
            />
          </Mono>
        </legend>
        <div className="flex flex-wrap gap-2">
          {shown.map((entry) => (
            <TapChip
              key={entry.key}
              label={entry.garment.name}
              isOn={ticked.has(entry.key)}
              field={form.field}
              onToggle={() => {
                const next = toggledIn(ticked, entry.key);
                setTicked(next);
                // The tap that crosses the line says so, once: a sighted
                // runner sees "Enough to start" appear (#1638 A60).
                if (isCrossingEnough(ticked.size, next.size)) {
                  form.announce(ENOUGH_SAID);
                } else if (next.size < ENOUGH_TO_START) {
                  // Under three, the region no longer says it either. It can
                  // hold nothing else here: a tap clears a failed save's
                  // words, and a save that worked has moved on.
                  form.announce("");
                }
              }}
            />
          ))}
        </div>
        <MoreDisclosure
          remaining={hidden.length}
          expanded={expanded}
          onToggle={() => {
            setExpanded((previous) => !previous);
          }}
        />
        <FieldMessage name="keys" error={form.fieldErrors.keys} />
      </fieldset>

      <div className="flex items-center justify-between border-t border-hairline pt-3">
        <Mono>Closet: {counted(ticked.size, "piece", "pieces")}</Mono>
        <Mono className="text-muted">
          {ticked.size >= ENOUGH_TO_START
            ? "Enough to start"
            : "Tap what you own"}
        </Mono>
      </div>

      <FormFailureBand
        failure={form.failure}
        onRetry={form.retry}
        retryRef={form.retryRef}
      />
      <SubmitButton label="Next" pendingLabel="Saving" pending={form.pending} />
      <button
        type="button"
        onClick={onSkip}
        className="target cursor-pointer self-start border-none bg-transparent p-0 text-body font-semibold text-ink underline underline-offset-4"
      >
        Skip for now
      </button>
    </form>
  );
}

/**
 * One offer: a real checkbox inside its label, so a reader hears the name
 * and the checked state, and the drawn `+` and `✓` are `aria-hidden`.
 *
 * `field()` carries the group's message to each control, and the
 * `onInput` that clears it.
 */
function TapChip({
  label,
  isOn,
  field,
  onToggle,
}: Readonly<{
  label: string;
  isOn: boolean;
  field: (name: string) => FieldProps;
  onToggle: () => void;
}>): JSX.Element {
  return (
    <label className={isOn ? CHIP_ON : CHIP_OFF}>
      {/* Fills the chip rather than being `sr-only`, which clips the
          input to a corner, so a pointer aimed at the chip would land on
          the `+` instead of the control. */}
      <input
        {...field("keys")}
        type="checkbox"
        className="absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none opacity-0"
        checked={isOn}
        onChange={onToggle}
      />
      <Mono step="sm" className="flex items-center gap-2">
        <span aria-hidden="true">{isOn ? "✓" : "+"}</span>
        <TapLabel label={label} />
      </Mono>
    </label>
  );
}

/**
 * A tap-list name, said where a reader would read its marks (#1124):
 * `5" shorts` is heard as "5-inch shorts" (owner, 2026-12-03). The name
 * the closet stores is the drawn one.
 */
function TapLabel({ label }: Readonly<{ label: string }>): JSX.Element {
  const said = saidGarmentWords(label);
  return said === undefined ? (
    <>{label}</>
  ) : (
    <Spoken shown={label} said={said} />
  );
}
