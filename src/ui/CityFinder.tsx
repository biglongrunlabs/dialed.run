import type { JSX, KeyboardEvent, ReactNode } from "react";
import { useId, useState } from "react";

import { cityLookupInput, cityNotFound } from "../lib/contracts/city-lookup";
import type { CityLookup, FoundPlace } from "../lib/contracts/city-lookup";
import { deviceTimeZone } from "../lib/dates";
import { chipPlaceName } from "../lib/place-name";
import { Dotted } from "./dotted";
import { Drawn } from "./heard-once";
import {
  FailureBand,
  INK_HOVER_CLASS,
  PendingLabel,
  TextField,
  inFlight,
} from "./form";
import type { FieldProps } from "./use-form-submit";

type FoundPlaces = Extract<CityLookup, { kind: "found" }>["places"];

export const CITY_HINT =
  "Add the state or country. We'll show you the place we found before we use it.";

/**
 * The lookup itself failed. A city that does not exist is a field message
 * instead.
 */
const LOOKUP_FAILED = {
  kicker: "Not found yet",
  message: "Couldn't look that up.",
};

const LOOKUP_FAILED_SAID = `${LOOKUP_FAILED.kicker}. ${LOOKUP_FAILED.message}`;

function weatherFor(place: string): string {
  return `Weather for ${place}.`;
}

function foundSaid(places: FoundPlaces, hasMore: boolean): string {
  const [first] = places;
  if (hasMore) {
    return `More than ${String(places.length)} places match. Pick yours, or add a state or country.`;
  }
  return places.length === 1
    ? weatherFor(chipPlaceName(first.address))
    : `${String(places.length)} places match. Pick yours.`;
}

type LookUp = (input: {
  data: { label: string; timeZone?: string | undefined };
}) => Promise<CityLookup>;

/**
 * The typed city, found and confirmed before it is used: nothing is saved
 * until Use this, and what that does is the caller's (`onUse`).
 *
 * **Enter means Find, never the surrounding form's submit**: on O1 the field
 * sits inside a form whose submit is Next.
 *
 * Nothing typed or no such place is a field message, because the fix is in the
 * field; a failed lookup is the band. `error`, the caller's message, shows
 * when the field has none of its own.
 *
 * Typing again clears what Find found, or Use this would point at a place the
 * name no longer matches.
 */
export function CityFinder({
  name,
  label,
  value,
  onChange,
  field,
  error,
  lookUp,
  onUse,
  using = false,
  announce,
  saying,
  footnote,
}: Readonly<{
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /**
  The surrounding form's `field`, so its read-only state applies and
  typing clears its message. Absent where there is no form around the
  field — Your conditions, where Find and Use this are the only actions.
  */
  field?: ((name: string) => FieldProps) | undefined;
  error?: string | undefined;
  lookUp: LookUp;
  onUse: (place: FoundPlace) => void;
  /**
  Use this is in flight — the caller's save, where there is one.
  */
  using?: boolean | undefined;
  /**
   * A line under the finder. Held back while the field has a message or the
   * lookup failed, when it would be a promise about a place nobody found.
   */
  footnote?: ReactNode;
  /**
  The screen's one status region (Accessibility Contract rule 08).
  */
  announce: (status: string) => void;
  /**
   * What that region is saying now: the same sentence, drawn, is then hidden
   * from a reader, so it is heard once.
   */
  saying?: string | undefined;
}>): JSX.Element {
  const [isFinding, setIsFinding] = useState(false);
  const [found, setFound] = useState<Found>();
  const [message, setMessage] = useState<string>();
  const [hasFailed, setHasFailed] = useState(false);

  function say(sentence: string): void {
    setMessage(sentence);
    announce(sentence);
  }

  function fail(): void {
    setHasFailed(true);
    announce(LOOKUP_FAILED_SAID);
  }

  async function find(): Promise<void> {
    if (isFinding) return;
    setFound(undefined);
    setMessage(undefined);
    setHasFailed(false);
    const parsed = cityLookupInput().safeParse({
      label: value,
      // run-zone -- the browser's own zone on purpose, not a run's time:
      // Find offers the cities in it first (Design 410, #1654)
      timeZone: deviceTimeZone(),
    });
    if (!parsed.success) {
      // One field, so one issue: the schema's own sentence for it.
      for (const issue of parsed.error.issues) say(issue.message);
      return;
    }
    setIsFinding(true);
    let answer: CityLookup;
    try {
      answer = await lookUp({ data: parsed.data });
    } catch {
      // A request that never came back is the same fact as a provider
      // that failed: nothing was looked up, and Try again is the way on.
      setIsFinding(false);
      fail();
      return;
    }
    setIsFinding(false);
    if (answer.kind === "found") {
      setFound({ places: answer.places, hasMore: answer.hasMore });
      announce(foundSaid(answer.places, answer.hasMore));
    } else if (answer.kind === "not-found") {
      say(cityNotFound(parsed.data.label));
    } else {
      fail();
    }
  }

  const surrounding = field?.(name);
  const shown = message ?? error;
  // `TextField` builds the description from `error` and `hint`; a second
  // pointer from here would repeat that id or name a missing one.
  const own = (): FieldProps => ({
    name,
    readOnly: (surrounding?.readOnly ?? false) || isFinding,
    "aria-invalid": shown === undefined ? undefined : true,
    "aria-describedby": undefined,
    onInput: () => {
      surrounding?.onInput();
      setMessage(undefined);
      setFound(undefined);
    },
  });

  return (
    <div data-part="city-finder" className="flex flex-col gap-3">
      {/* Enter anywhere in here is Find, and must not reach the surrounding
          form's submit. `presentation`: it only catches what bubbles. */}
      <div
        role="presentation"
        onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          void find();
        }}
      >
        <TextField
          name={name}
          label={label}
          value={value}
          onChange={onChange}
          field={own}
          error={shown}
          // Heard in the region (`say`), so drawn for the eye only while it
          // is said there (#1123). A surrounding form's message is never
          // this finder's to hide.
          isErrorHeard={isSaid(message, saying)}
          hint={CITY_HINT}
          autoComplete="address-level2"
          action={
            <button
              type="button"
              data-part="find"
              {...inFlight(isFinding)}
              onClick={() => {
                void find();
              }}
              className="target cursor-pointer rounded-pill border border-hairline bg-transparent px-5 py-3 text-body font-semibold text-ink dark:border-hairline-2"
            >
              <PendingLabel
                label="Find"
                pendingLabel="Finding"
                pending={isFinding}
              />
            </button>
          }
        />
      </div>
      {found === undefined ? undefined : (
        <ResolvedCard
          found={found}
          using={using}
          onUse={onUse}
          saying={saying}
        />
      )}
      {hasFailed ? (
        <FailureBand
          kicker={LOOKUP_FAILED.kicker}
          message={LOOKUP_FAILED.message}
          onRetry={() => {
            void find();
          }}
          // Said in the region, so drawn for the eye only while it is
          // (#1123); Try again stays a reader's.
          isHeard={saying === LOOKUP_FAILED_SAID}
        />
      ) : undefined}
      {unlessAnswered(message, hasFailed, footnote)}
    </div>
  );
}

interface Found {
  readonly places: FoundPlaces;
  readonly hasMore: boolean;
}

interface Choosing {
  readonly using: boolean;
  readonly onUse: (place: FoundPlace) => void;
}

/**
 * What Find found. Nothing is saved until Use this is pressed.
 */
function ResolvedCard({
  found,
  using,
  onUse,
  saying,
}: Readonly<
  Choosing & { found: Found; saying: string | undefined }
>): JSX.Element {
  const { places, hasMore } = found;
  const [first] = places;
  return (
    <div
      data-part="resolved"
      className="flex flex-col gap-3 rounded-card border border-hairline bg-ground p-4"
    >
      {places.length === 1 ? (
        <FoundSentence
          found={first}
          using={using}
          onUse={onUse}
          saying={saying}
        />
      ) : (
        <>
          <ul role="list" className="m-0 flex list-none flex-col gap-3 p-0">
            {places.map((place) => (
              <li key={place.stamp}>
                <FoundRow found={place} using={using} onUse={onUse} />
              </li>
            ))}
          </ul>
          <span data-part="narrow" className="text-small text-quiet">
            {hasMore ? MORE_PLACES : NOT_IT}
          </span>
        </>
      )}
    </div>
  );
}

const NOT_IT = "Not it? Add more to the name.";

const MORE_PLACES =
  "More places match. Add a state or country, like “Portland, Maine”.";

/**
 * The one city Find found, named as the chip it turns into names it. Use this
 * still hands on Find's own string.
 */
function FoundSentence({
  found,
  using,
  onUse,
  saying,
}: Readonly<
  Choosing & { found: FoundPlace; saying: string | undefined }
>): JSX.Element {
  const resolvedId = useId();
  const place = chipPlaceName(found.address);
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-body">
        {/* The id is inside the hidden part: a description reads the node
            it points at even when that node is hidden, but skips a hidden
            node inside it. */}
        <Drawn isHeard={saying === weatherFor(place)}>
          <span id={resolvedId}>
            Weather for <strong>{place}</strong>
          </span>
        </Drawn>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <UseThis
          found={found}
          describedBy={resolvedId}
          using={using}
          onUse={onUse}
        />
        <span className="text-small text-quiet">{NOT_IT}</span>
      </div>
    </div>
  );
}

function FoundRow({
  found,
  using,
  onUse,
}: Readonly<Choosing & { found: FoundPlace }>): JSX.Element {
  const nameId = useId();
  const { city, region, country } = found.parts;
  const area = region === undefined ? [country] : [region, country];
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p id={nameId} className="m-0 text-body">
        <strong>{city}</strong>{" "}
        <span className="block text-small text-quiet">
          <Dotted parts={area} />
        </span>
      </p>
      <UseThis found={found} describedBy={nameId} using={using} onUse={onUse} />
    </div>
  );
}

/**
 * Use this, for one city Find found. "Use this" alone does not say what
 * this is; the city's name beside it does, so it is the button's
 * description.
 */
function UseThis({
  found,
  describedBy,
  using,
  onUse,
}: Readonly<
  Choosing & { found: FoundPlace; describedBy: string }
>): JSX.Element {
  return (
    <button
      type="button"
      data-part="use-this"
      aria-describedby={describedBy}
      {...inFlight(using)}
      onClick={() => {
        onUse(found);
      }}
      className={`target cursor-pointer rounded-pill border-none bg-ink px-5 py-3 text-body font-bold text-ground ${INK_HOVER_CLASS}`}
    >
      <PendingLabel label="Use this" pendingLabel="Saving" pending={using} />
    </button>
  );
}

/**
 * Whether the status region is saying this field message now: only a
 * message the finder holds counts, never a surrounding form's.
 */
function isSaid(
  message: string | undefined,
  saying: string | undefined,
): boolean {
  return message !== undefined && saying === message;
}

function unlessAnswered(
  message: string | undefined,
  hasFailed: boolean,
  footnote: ReactNode,
): ReactNode {
  return message === undefined && !hasFailed ? footnote : undefined;
}
