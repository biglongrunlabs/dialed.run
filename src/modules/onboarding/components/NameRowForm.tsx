import type { JSX } from "react";
import { useId, useState } from "react";

import {
  alsoDescribedBy,
  CHIP,
  FormFailureBand,
  FormStatus,
  Mono,
  SubmitButton,
  TextField,
  useFormSubmit,
} from "../../../ui";
import { whileFresh } from "../../../lib/seen-revision";
import { nameIdentityInput } from "../inputs";
import type { ShownName } from "../../../lib/contracts";
import type { NameIdentity } from "../inputs";
import type { NamedResult } from "../naming";

const LABELS = { brand: "Brand", model: "Model" };

export type NameRowFormProps = Readonly<{
  itemId: string;
  /**
  The tap-list name, kept when only a brand is given.
  */
  label: string;
  /**
  The brand and name the page shows, which the naming is held to (#1407).
  */
  shown: ShownName;
  nameGarment: (input: {
    data: { itemId: string; shown: ShownName } & NameIdentity;
  }) => Promise<NamedResult>;
  /**
   * Names, not ids: the runner may type a brand on no list, so the form
   * always sends a name and the server finds or creates the row by its
   * normalized form. That form is unique, so a name is a safe React key.
   */
  brandOptions: readonly string[];
  onBrandInput: (value: string) => void;
  /**
  Product names for the typed brand.
  */
  modelOptions: readonly string[];
  onNamed: (result: NamedResult) => void;
  /**
  Reads the page again when a naming is refused as out of date (#1407).
  */
  onStale?: (() => void) | undefined;
}>;

/**
 * The two fields P2.5 asks for, expanded in place (design §AC2).
 *
 * **Brand alone is enough**: the row then keeps its own name and stays on
 * offer (rule 04). There is no photo field, because naming is about which
 * product this is, not how it looks. Links are pasted above the list
 * (`PasteFirst`), not here.
 */
export function NameRowForm({
  itemId,
  label,
  shown,
  nameGarment,
  brandOptions,
  onBrandInput,
  modelOptions,
  onNamed,
  onStale,
}: NameRowFormProps): JSX.Element {
  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const noteId = useId();

  const form = useFormSubmit({
    carry: "page",
    schema: nameIdentityInput,
    // A refusal means the page showed a name the piece no longer has, so
    // it is read again: the next press holds what the piece reads now.
    action: (values) =>
      whileFresh(
        () => nameGarment({ data: { itemId, shown, ...values } }),
        onStale,
      ),
    onSuccess: onNamed,
    successMessage: `${label} named.`,
    labels: LABELS,
  });

  const isNoteShown = form.fieldErrors.brand === undefined;

  return (
    <form
      method="post"
      ref={form.formRef}
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit({ brand, model: model === "" ? undefined : model });
      }}
    >
      <FormStatus>{form.status}</FormStatus>

      <TextField
        name="brand"
        label={LABELS.brand}
        value={brand}
        onChange={(value) => {
          setBrand(value);
          onBrandInput(value);
        }}
        field={form.field}
        error={form.fieldErrors.brand}
        autoComplete="off"
      />
      <SuggestionChips
        label="Suggested brands"
        options={brandOptions}
        picked={brand}
        onPick={(option) => {
          setBrand(option);
          onBrandInput(option);
          form.markField("brand", undefined);
        }}
      />

      <TextField
        name="model"
        label={LABELS.model}
        value={model}
        onChange={setModel}
        // The note after Save says Model is optional, so it is read with
        // the field, before Save, while it shows.
        field={(name, id) =>
          alsoDescribedBy(
            form.field(name, id),
            isNoteShown ? noteId : undefined,
          )
        }
        error={form.fieldErrors.model}
        autoComplete="off"
      />
      <SuggestionChips
        label="Suggested models"
        options={modelOptions}
        picked={model}
        onPick={setModel}
      />

      <FormFailureBand
        failure={form.failure}
        onRetry={form.retry}
        retryRef={form.retryRef}
      />
      {/* The note goes while Brand shows its message, which says the
          same thing. */}
      <div data-part="save-row" className="flex flex-wrap items-center gap-3">
        <SubmitButton
          label="Save"
          pendingLabel="Saving"
          pending={form.pending}
          tone="hugging"
        />
        {isNoteShown ? (
          <span id={noteId} className="text-small text-quiet">
            Brand alone is enough.
          </span>
        ) : undefined}
      </div>
    </form>
  );
}

/**
 * Suggestions as chips under their field: a tap fills the field, and
 * anything else is still typed.
 */
function SuggestionChips({
  label,
  options,
  picked,
  onPick,
}: Readonly<{
  /**
  The group's accessible name.
  */
  label: string;
  options: readonly string[];
  picked: string;
  onPick: (option: string) => void;
}>): JSX.Element | undefined {
  if (options.length === 0) return undefined;
  return (
    <div
      data-part="suggestions"
      role="group"
      aria-label={label}
      className="flex flex-wrap gap-2"
    >
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === picked}
          onClick={() => {
            onPick(option);
          }}
          className={`target ${CHIP}`}
        >
          <Mono step="xs">{option}</Mono>
        </button>
      ))}
    </div>
  );
}
