import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import type {
  CityLookup,
  FoundPlace,
  Place,
} from "../../../../lib/contracts/city-lookup";
import type { ResolvedPlace, Units } from "../../../../lib/contracts";
import { measuredLine, rangeForms } from "../../../../lib/contracts/measures";
import { formatTemp, PRECIP_WORD } from "../../../../lib/contracts/temperature";
import {
  Bracketed,
  BracketHeadline,
  CityFinder,
  ControlFailureBand,
  FailureBand,
  Mono,
  SECONDARY_PILL,
  useControlAction,
  WeatherAttribution,
} from "../../../../ui";
import type { ConsensusBand, ConsensusResult, WindowDays } from "../consensus";
import { SHARE_WORDS, summarySentence, withShares } from "../bar-share";
import type { BarShare } from "../bar-share";
import { chipPlaceName } from "../../../../lib/place-name";
import { uiGroupLabels } from "../../groups";
import { lookupFailure } from "../../lookup-failure";
import { BOUND_SEPARATOR } from "../../posted";
import type { ConditionsHome } from "../home";

interface Coords {
  lat: number;
  lng: number;
}

type SaveCity = (input: { data: Place }) => Promise<unknown>;
type LookUpCity = (input: { data: { label: string } }) => Promise<CityLookup>;

/**
 * What the tab is showing.
 *
 * - `waiting`: asking for the location and fetching, one state.
 * - `denied`: no location, and no city saved.
 * - `no-weather`: no reading for the place, or a saved city label with no
 *   coordinates.
 * - `failed`: the read itself failed; the band retries.
 * - a `ConsensusResult`: matched, widened, or too few.
 */
type TabState =
  "waiting" | "denied" | "no-weather" | ConsensusResult | { failed: string };

/**
 * "Your conditions" (E2-lite), in round 22's four drawn states and the
 * block it waits for.
 *
 * Loaded on demand rather than in the route's loader: it needs the
 * browser's location, which the server rendering the page does not have,
 * and asking for it before the tab is opened would prompt every visitor
 * for a permission most of them never use. **A saved location skips the
 * prompt entirely**, and a runner who has typed a city is never asked
 * again.
 */
export function ConditionsTab({
  home,
  locate,
  conditionsFor,
  lookUpCity,
  saveCity,
  units,
  announce,
  saying,
}: Readonly<{
  home: ConditionsHome;
  /**
  The browser's location, or nothing when it is refused or unavailable.
  */
  locate: () => Promise<Coords | undefined>;
  conditionsFor: (input: {
    data: Coords;
  }) => Promise<ConsensusResult | undefined>;
  lookUpCity: LookUpCity;
  saveCity: SaveCity;
  units: Units;
  /**
  Says a sentence in the screen's one status region (Accessibility Contract
  rule 08), which is Feed's, so the save's line outlives the city form.
  */
  announce: (status: string) => void;
  /**
  What that region is saying now.
  */
  saying: string;
}>) {
  const [state, setState] = useState<TabState>("waiting");
  // A city saved on this tab outranks the loader's older `home`, so a retry
  // does not prompt for the location again.
  const saved = useRef<Coords>(undefined);
  // The place's name, shown so a bare "Portland" cannot silently be the
  // wrong one. The browser's own location has none. Only a city saved here is
  // state: `home`'s is read each time, or one changed in Settings would show
  // its weather under the old name (#2276).
  const [savedName, setSavedName] = useState<string | undefined>();
  const homeName = home.coords === undefined ? undefined : home.cityLabel;
  const placeName = savedName ?? homeName;

  const lookAt = useCallback(
    async (coords: Coords) => {
      setState("waiting");
      try {
        setState((await conditionsFor({ data: coords })) ?? "no-weather");
      } catch (error: unknown) {
        setState({ failed: lookupFailure(error) });
      }
    },
    [conditionsFor],
  );

  const look = useCallback(async () => {
    setState("waiting");
    const coords = saved.current ?? home.coords ?? (await locate());
    if (coords === undefined) {
      setState(home.cityLabel === undefined ? "denied" : "no-weather");
      return;
    }
    await lookAt(coords);
  }, [home, locate, lookAt]);

  useEffect(() => {
    void look();
  }, [look]);

  return (
    <>
      {placeName === undefined ? undefined : (
        <ResolvedPlace address={placeName} />
      )}
      <StateBlock
        state={state}
        units={units}
        place={placeName ?? home.cityLabel}
        city={{ lookUpCity, saveCity, announce, saying }}
        onSaved={(city) => {
          saved.current = { lat: city.lat, lng: city.lng };
          setSavedName(city.cityLabel);
          return lookAt(saved.current);
        }}
        onRetry={() => {
          void look();
        }}
      />
    </>
  );
}

/**
 * The place being looked at, by the short name O1's chip shows
 * (`chipPlaceName`). The saved label stays the provider's.
 */
function ResolvedPlace({ address }: Readonly<{ address: string }>) {
  return (
    <p data-part="resolved-place" className="m-0 text-muted">
      <Mono step="xs">Weather for {chipPlaceName(address)}</Mono>
    </p>
  );
}

interface CityActions {
  lookUpCity: LookUpCity;
  saveCity: SaveCity;
  announce: (status: string) => void;
  /**
  What the screen's region is saying now (#1123: drawn copy it says is hidden).
  */
  saying: string;
}

function StateBlock({
  state,
  units,
  place,
  city,
  onSaved,
  onRetry,
}: Readonly<{
  state: TabState;
  units: Units;
  /**
  The place's name, when there is one, for "No weather for {place} yet".
  */
  place: string | undefined;
  city: CityActions;
  onSaved: (city: Place) => Promise<void>;
  onRetry: () => void;
}>) {
  if (state === "waiting") {
    return (
      <div
        data-part="match-block"
        data-state="waiting"
        aria-busy="true"
        className="flex flex-col gap-2 border-b border-hairline py-5"
      >
        <TabNameEyebrow />
        <BracketHeadline pending>Finding weather</BracketHeadline>
      </div>
    );
  }
  if (state === "denied") {
    return <CityForm {...city} onSaved={onSaved} />;
  }
  if (state === "no-weather") return <NoWeather place={place} />;
  if ("failed" in state) {
    return (
      <FailureBand
        kicker="Didn't load"
        message={state.failed}
        onRetry={onRetry}
      />
    );
  }
  if (state.status === "too-few") {
    return <TooFew band={state.band} units={units} />;
  }
  return <Matched result={state} units={units} />;
}

/**
 * "Your conditions" over a state: the name of the Feed's tab, which sits
 * straight above it. Drawn, not said: a reader has just heard the tab
 * say it. `flex` so the hidden wrapper adds no line box of its own.
 */
function TabNameEyebrow() {
  return (
    <span aria-hidden="true" className="flex">
      <Eyebrow>Your conditions</Eyebrow>
    </span>
  );
}

function Eyebrow({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <Mono step="xs" className="text-muted">
      {children}
    </Mono>
  );
}

/**
 * What was matched, in words: `44° and damp`. The viewer's own feels-like,
 * because the eyebrow already says FEELS and gives the band.
 */
export function matchedConditions(band: ConsensusBand, units: Units): string {
  return `${formatTemp(band.feelsC, units.temp)} and ${PRECIP_WORD[band.precip]}`;
}

/**
 * The same, in the app's drawn feels-like form: `feels 36° damp` (D-212),
 * as the kit picker's chip says it. E1's compact line speaks this way
 * (R65·383).
 */
export function feelsConditions(band: ConsensusBand, units: Units): string {
  return measuredLine(
    [
      [
        { kind: "temp", tempC: band.feelsC, feels: "feels" },
        { kind: "word", word: PRECIP_WORD[band.precip] },
      ],
    ],
    units,
  ).shown;
}

/**
 * `SAME CONDITIONS · FEELS [41–47°] · DAMP · 3 DAYS`. Names only what was
 * matched: no wind and no place, because the match ignores both.
 */
export function SameConditionsEyebrow({
  band,
  windowDays,
  units,
}: Readonly<{ band: ConsensusBand; windowDays?: WindowDays; units: Units }>) {
  // Drawn with the range in brackets, said in words (round 53 #162.3):
  // "38–46°" is read as a dash, a minus or nothing.
  const { said } = measuredLine(
    [
      [{ kind: "word", word: "Same conditions" }],
      [{ kind: "range", minC: band.minC, maxC: band.maxC, feels: "feels" }],
      [{ kind: "word", word: PRECIP_WORD[band.precip] }],
      ...(windowDays === undefined
        ? []
        : [[{ kind: "word", word: `${String(windowDays)} days` } as const]]),
    ],
    units,
  );
  return (
    <Mono step="xs">
      {/* Each "·" bound to the words after it, and the window one phrase
          (FEED-02, R55·204): a phone never breaks "3" from "days". */}
      <span aria-hidden="true">
        Same conditions{BOUND_SEPARATOR}Feels{" "}
        <Bracketed step="xs">
          {rangeForms(band.minC, band.maxC, units.temp).shown}
        </Bracketed>
        {BOUND_SEPARATOR}
        {PRECIP_WORD[band.precip]}
        {windowDays === undefined
          ? undefined
          : `${BOUND_SEPARATOR}${String(windowDays)}\u{A0}days`}
      </span>
      <span className="sr-only normal-case">{said}</span>
    </Mono>
  );
}

function CityForm({
  lookUpCity,
  saveCity,
  announce,
  saying,
  onSaved,
}: Readonly<CityActions & { onSaved: (city: Place) => Promise<void> }>) {
  const [typed, setTyped] = useState("");
  const save = useControlAction({
    action: async (found: FoundPlace) => saveCity({ data: placeOf(found) }),
    kicker: "Not saved",
    onSuccess: async (found) => {
      const place = placeOf(found);
      // R57·260: the new place's weather is the confirmation; a screen
      // reader hears the hand-off, politely.
      announce(`Saved. Weather for ${chipPlaceName(place.cityLabel)}.`);
      await onSaved(place);
    },
  });

  // Not a failure: the runner said no, and that is allowed — so no band
  // and no yellow, just the question the location would have answered.
  return (
    <div
      data-part="match-block"
      data-state="location-denied"
      className="flex flex-col gap-4 py-5"
    >
      <TabNameEyebrow />
      <h2 className="m-0 font-display text-title uppercase">
        Where do you run?
      </h2>
      <p className="m-0 text-lead">
        We couldn&rsquo;t get your location. Type your city and we&rsquo;ll
        match its weather instead.
      </p>
      <CityFinder
        name="cityLabel"
        label="Your city"
        value={typed}
        onChange={setTyped}
        lookUp={lookUpCity}
        onUse={(found) => {
          void save.run(found);
        }}
        using={save.pending}
        announce={announce}
        saying={saying}
        footnote={
          // A promise before Use this; the finder holds it back under "not
          // found". After a save the status region confirms instead.
          <p data-part="city-note" className="m-0 text-small text-muted">
            We&rsquo;ll save it to your settings. Change it any time under You.
          </p>
        }
      />
      <ControlFailureBand
        failure={save.failure}
        onRetry={save.retry}
        retryRef={save.retryRef}
      />
    </div>
  );
}

/**
The found place as the profile stores it: the provider's name is the label.
*/
function placeOf(found: FoundPlace): Place {
  return {
    cityLabel: found.address,
    lat: found.lat,
    lng: found.lng,
    stamp: found.stamp,
  };
}

function OpenTheCall() {
  return (
    <Link to="/call" className={`target ${SECONDARY_PILL} no-underline`}>
      Open the Call
    </Link>
  );
}

/**
 * Round 22's No matches: the window already widened, and the sentence
 * says why there is nothing — the privacy floor, not an empty world.
 */
function TooFew({
  band,
  units,
}: Readonly<{ band: ConsensusBand; units: Units }>) {
  return (
    <div className="flex flex-col">
      <div
        data-part="match-block"
        data-state="no-matches"
        className="flex flex-col gap-2 border-b border-hairline py-5 text-muted"
      >
        <SameConditionsEyebrow band={band} units={units} />
        <h2 className="m-0 font-display text-title uppercase text-ink">
          Not enough runs yet
        </h2>
      </div>
      <div className="flex flex-col gap-4 py-5">
        <p className="m-0 text-lead">
          Fewer than five runners logged {matchedConditions(band, units)} in two
          weeks, which is too few to show without showing who.
        </p>
        <p className="m-0 text-body text-quiet">
          Your own record in these temps is on the Call.
        </p>
        <OpenTheCall />
        <WeatherAttribution />
      </div>
    </div>
  );
}

/**
 * A bar's colour, never alone: `SHARE_WORDS` is drawn beside it (rule 10).
 * Pink is every word but Some.
 */
const BAR_FILL = {
  all: "bg-action",
  most: "bg-action",
  some: "bg-hairline-2",
} as const satisfies Record<BarShare, string>;

/**
 * The line under the bars: what the matched runners who called it dialed
 * wore. None dialed, or no garment type worn by two of them, is no line.
 */
function SummarySentence({
  dialed,
}: Readonly<{
  dialed: Extract<ConsensusResult, { status: "matched" }>["dialed"];
}>) {
  const sentence = summarySentence(dialed);
  return sentence === undefined ? undefined : (
    <p
      data-part="summary"
      className="m-0 border-t border-hairline pt-3 text-body"
    >
      {sentence}
    </p>
  );
}

/**
 * No reading for where the runner is, or a saved city with no coordinates.
 * Law 5: say we do not know, never that nobody ran.
 */
function NoWeather({ place }: Readonly<{ place: string | undefined }>) {
  // In the chip's name, as everywhere the place is shown (R58·294).
  const name = place === undefined ? "where you are" : chipPlaceName(place);
  return (
    <div
      data-part="match-block"
      data-state="no-weather"
      className="flex flex-col gap-4 py-5"
    >
      <TabNameEyebrow />
      <h2 className="m-0 font-display text-title uppercase">No weather yet</h2>
      <p className="m-0 text-lead">
        No weather for {name} yet. It shows after the first reading.
      </p>
      <OpenTheCall />
    </div>
  );
}

/**
 * Past the floor: how many runners, and what they wore. Only a match gets
 * the teal block; the empty states sit on paper.
 */
function Matched({
  result,
  units,
}: Readonly<{
  result: Extract<ConsensusResult, { status: "matched" }>;
  units: Units;
}>) {
  const isWidened = result.windowDays === 14;
  const conditions = matchedConditions(result.band, units);
  const bars = withShares(result.groups, result.runners);
  return (
    <div className="flex flex-col">
      <div
        data-part="match-block"
        data-state={isWidened ? "widened" : "matched"}
        className="flex flex-col gap-2 rounded-card bg-teal px-5 py-5 text-accent-ink"
      >
        <SameConditionsEyebrow
          band={result.band}
          windowDays={result.windowDays}
          units={units}
        />
        <h2 className="m-0 font-display text-title uppercase">
          {String(result.runners)} runners logged this
        </h2>
        <p className="m-0 text-body">
          {isWidened
            ? `In ${conditions}, wherever they were. Too few in three days, so this looks back two weeks.`
            : `In ${conditions}, in the last three days, wherever they were.`}
        </p>
      </div>
      <div className="flex flex-col gap-3 py-5">
        {result.groups.length === 0 ? undefined : (
          <>
            {/* A heading, so moving by heading reaches it (#1127). */}
            <h3 className="m-0 text-muted">
              <Mono step="xs">What they wore</Mono>
            </h3>
            <ul role="list" className="m-0 flex list-none flex-col gap-2 p-0">
              {bars.map(({ row, share }) => {
                return (
                  <li
                    key={row.group}
                    data-share={share}
                    className="flex items-center gap-3"
                  >
                    {/* A fixed track at every width, so the bar never
                        becomes the row (R55·208). */}
                    <span className="h-6 w-24 shrink-0 rounded-tight bg-tint">
                      <span
                        className={`block h-full rounded-tight ${BAR_FILL[share]}`}
                        style={{
                          width: `${String(Math.round((row.runners / result.runners) * 100))}%`,
                        }}
                      />
                    </span>
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-body">
                      {uiGroupLabels()[row.group]}
                      <Mono step="xs" className="text-muted">
                        {SHARE_WORDS[share]}
                      </Mono>
                      <Mono className="text-muted">
                        {/* Drawn as a fraction, said as words: a reader
                            speaks "5/6" as "five slash six". */}
                        <span aria-hidden="true">
                          {String(row.runners)}/{String(result.runners)}
                        </span>
                        <span className="sr-only">
                          {`${String(row.runners)} of ${String(result.runners)} runners`}
                        </span>
                      </Mono>
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <SummarySentence dialed={result.dialed} />
        <WeatherAttribution />
      </div>
    </div>
  );
}
