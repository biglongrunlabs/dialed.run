import { useCallback, useState } from "react";
import type { JSX, ReactNode } from "react";

import { PASSWORD_MIN_LENGTH } from "../lib/contracts";
import { FormField, labelIdFor } from "./form";
import { describedByFor } from "./use-form-submit";
import type { FieldProps } from "./use-form-submit";

/**
 * The Form Contract's field with a Show control inside the box. `FormField`
 * rather than `TextField` because the box holds two things, so the input's
 * attributes are set here from `field()`.
 *
 * `focusOnArrival` is for a log-in whose email is already filled (Au7).
 */
export function PasswordField({
  name = "password",
  label,
  value,
  onChange,
  field,
  error,
  hint,
  autoComplete,
  focusOnArrival = false,
  describedBy,
  labelEnd,
}: Readonly<{
  /**
   * The field's name and id. `currentPassword` where a form asks for the
   * current one.
   */
  name?: string | undefined;
  label: string;
  value: string;
  onChange: (value: string) => void;
  field: (name: string) => FieldProps;
  error?: string | undefined;
  hint?: string | undefined;
  autoComplete: "current-password" | "new-password";
  focusOnArrival?: boolean | undefined;
  /**
   * The id of a sentence elsewhere on the page that the field should be
   * read with, after its own: Au7's notice, which arrival focus skips.
   */
  describedBy?: string | undefined;
  /**
  A link at the label row's right: log-in's "Forgot it?" (A-06).
  */
  labelEnd?: ReactNode;
}>): JSX.Element {
  const [isShown, setIsShown] = useState(false);
  // Held stable: an inline callback ref is new on every render, so React would
  // re-run it on each keystroke and pull the cursor here from Email.
  const focusOnArrivalRef = useCallback(
    (node: HTMLInputElement | null) => {
      if (focusOnArrival) node?.focus();
    },
    [focusOnArrival],
  );

  return (
    <FormField
      name={name}
      label={label}
      error={error}
      hint={hint}
      labelEnd={labelEnd}
    >
      <input
        {...field(name)}
        // Whichever of its own hint and message is showing, then the
        // page's sentence.
        aria-describedby={describedByFor(name, { hint, error }, describedBy)}
        ref={focusOnArrivalRef}
        id={name}
        type={isShown ? "text" : "password"}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className="w-full border-none bg-transparent"
      />
      {/* The 44px target must not grow the box: the box has no vertical
          padding, so `self-stretch` gives the toggle its full inner height.
          The hit area is the element itself, with no pseudo-element. */}
      <button
        type="button"
        aria-controls={name}
        // Read with the field it shows: "Show, Password" in a buttons
        // list, where `aria-controls` is not spoken (#1637 A18).
        aria-describedby={labelIdFor(name)}
        onClick={() => {
          setIsShown((shown) => !shown);
        }}
        className="target shrink-0 cursor-pointer self-stretch border-none bg-transparent p-0 text-small font-semibold text-ink"
      >
        {/* The name holds only what is on screen; the description says which
            field. */}
        {isShown ? "Hide" : "Show"}
      </button>
    </FormField>
  );
}

/**
 * A password being set — sign-up's floor, said as its hint (round 26 #18:
 * "At least 10 characters."). Reset and Change password both ask for one.
 */
export function NewPasswordField({
  value,
  onChange,
  field,
  error,
}: Readonly<{
  value: string;
  onChange: (value: string) => void;
  field: (name: string) => FieldProps;
  error?: string | undefined;
}>): JSX.Element {
  return (
    <PasswordField
      label="New password"
      autoComplete="new-password"
      value={value}
      onChange={onChange}
      field={field}
      error={error}
      hint={`At least ${String(PASSWORD_MIN_LENGTH)} characters.`}
    />
  );
}
