/**
 * The three refusals a multipart upload makes: is this a form, is the named
 * part a file, is it under the cap. For `feed/entries/photos` and
 * `runs/inputs`; it answers with a problem, not an error, so each keeps its own
 * error type and its own words.
 *
 * The size checked is the **declared** one, before the bytes are copied out of
 * the form. The body itself is already bounded, in
 * `modules/ops/edge/body-cap.ts`.
 */
export type FilePartProblem = "not-form-data" | "missing" | "too-large";

/**
 * `ok` carries the `form` too, so a caller that needs the other parts does not
 * narrow `unknown` again through a branch nothing can reach.
 */
export type FilePart =
  | Readonly<{ ok: true; file: File; form: FormData }>
  | Readonly<{ ok: false; problem: FilePartProblem }>;

export function filePartFrom(
  input: unknown,
  field: string,
  maxBytes: number,
): FilePart {
  if (!(input instanceof FormData)) {
    return { ok: false, problem: "not-form-data" };
  }
  const file = input.get(field);
  if (!(file instanceof File)) {
    return { ok: false, problem: "missing" };
  }
  if (file.size > maxBytes) {
    return { ok: false, problem: "too-large" };
  }
  return { ok: true, file, form: input };
}
