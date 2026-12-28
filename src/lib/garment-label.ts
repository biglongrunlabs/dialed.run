/**
 * How a garment is named on screen. One function, so the visible label and the
 * accessible name cannot disagree. In `lib` because `safety` needs it and
 * cannot import `closet`, which imports it.
 */
export function garmentLabel(input: {
  name: string;
  brand: string | null;
  isGeneric: boolean;
}): string {
  return input.isGeneric || input.brand === null
    ? input.name
    : `${input.brand} ${input.name}`;
}
