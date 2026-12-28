import { entryTags, verdictScale } from "../../../../lib/contracts";
import {
  ChoiceList,
  Dotted,
  Mono,
  SECONDARY_PILL,
  Sheet,
} from "../../../../ui";
import type { FieldProps } from "../../../../ui";
import { ITEM_FLAG_LABELS, ITEM_FLAG_OPTIONS, tagLabel } from "../chips";
import type { EntryTag, ItemFlagChoice } from "../chips";
import { ChipRow, ChipToggle } from "./VerdictChips";

/**
 * A3b: what A3's few suggested chips cannot hold. Every kit garment as Fine /
 * Too much / Not enough, then every tag.
 *
 * It edits the same answer the chips do, not a copy: a choice here is a pressed
 * chip on A3 when the sheet closes. Done and swipe-down both keep; nothing asks
 * to discard.
 */
interface SpecificsSheetProps {
  open: boolean;
  onClose: () => void;
  verdict: number | undefined;
  items: readonly { itemId: string; name: string }[];
  answer: SpecificsAnswer;
  field: (name: string) => FieldProps;
}

interface SpecificsAnswer {
  flagFor: (itemId: string) => ItemFlagChoice;
  onFlag: (itemId: string, flag: ItemFlagChoice) => void;
  tags: ReadonlySet<string>;
  onTag: (tag: EntryTag) => void;
}

export function SpecificsSheet({
  open,
  onClose,
  verdict,
  items,
  answer,
  field,
}: Readonly<SpecificsSheetProps>) {
  return (
    <Sheet open={open} onClose={onClose} label="Anything specific?">
      <div className="flex flex-col gap-6">
        {/* The sheet's label is its title (#643); this is the line under it. */}
        <Mono step="xs" className="text-muted">
          <Dotted parts={specificsLine(verdict)} />
        </Mono>

        <SpecificsBody items={items} answer={answer} field={field} />

        <button
          type="button"
          onClick={onClose}
          className={`target ${SECONDARY_PILL}`}
        >
          Done
        </button>
      </div>
    </Sheet>
  );
}

/**
 * The line under A3b's title: the verdict these specifics qualify, or
 * "optional" alone before one. In parts for `Dotted`, which draws a dot and
 * says a comma.
 */
export function specificsLine(verdict: number | undefined): readonly string[] {
  const label = verdictScale.find((step) => step.value === verdict)?.label;
  return label === undefined ? ["Optional"] : [label, "optional"];
}

/**
 * A3b's body, between its title and Done: a group per garment, then the
 * tags. The sheet below the desk and the push at it (Round 54 · 164.3)
 * draw it alike.
 */
export function SpecificsBody({
  items,
  answer,
  field,
}: Readonly<Pick<SpecificsSheetProps, "items" | "answer" | "field">>) {
  const { flagFor, onFlag, tags, onTag } = answer;
  return (
    <>
      {items.map((item) => (
        // One group per garment, legended with its name, so a reader
        // entering the group hears which piece it is about.
        <ChoiceList
          key={item.itemId}
          name={`flag-${item.itemId}`}
          legend={item.name}
          layout="chips"
          options={ITEM_FLAG_OPTIONS}
          optionLabels={ITEM_FLAG_LABELS}
          value={flagFor(item.itemId)}
          field={field}
          onChange={(next) => {
            onFlag(item.itemId, next);
          }}
        />
      ))}

      <section className="flex flex-col gap-2">
        <h3>
          <Mono step="xs">Tags</Mono>
        </h3>
        <ChipRow>
          {entryTags.map((tag) => (
            <ChipToggle
              key={tag}
              pressed={tags.has(tag)}
              readOnly={false}
              onToggle={() => {
                onTag(tag);
              }}
            >
              {tagLabel(tag)}
            </ChipToggle>
          ))}
        </ChipRow>
      </section>
    </>
  );
}
