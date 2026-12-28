import { Link, createFileRoute } from "@tanstack/react-router";

import { requireSession } from "../../modules/auth/functions";
import { viewerUnitsQuery } from "../../modules/feed/functions";
import { BelledLayout } from "../../modules/notifications/components/BelledLayout";
import { bellStateFn } from "../../modules/notifications/functions";
import { UploadForm } from "../../modules/runs/imports/components/UploadForm";
import {
  getGarminPickerFn,
  getImportOutcomeFn,
  importGarminActivityFn,
  isGarminImportEnabledFn,
  retimeRunFn,
  startFileImport,
} from "../../modules/runs/functions";
import { newRunSearch } from "../../modules/runs/client";
import { ReminderDayLine } from "../../modules/runs/strava/components/ReminderDayLine";
import { DeskSplit, Page } from "../../ui";

/**
Screen A1: upload & auto-conditions (docs/product.md). Every outcome — the
parsed card, a duplicate's receipt, a parse failure, a stall — renders here,
in place; nothing navigates while a file is read (round 22). The page is
the 620 column every runner screen is (R54·168.1), with no rail (R55·233).
At desk it starts where A2's does, an empty rail's track to its right
(R62·340.1).
*/
export const Route = createFileRoute("/runs/new")({
  // D-102's name for the page, in round 30 #4b's words.
  staticData: { savedPage: "Log a run", title: "Log a run" },
  validateSearch: newRunSearch,
  beforeLoad: ({ location }) => requireSession(location),
  loader: async () => {
    // fallow-ignore-next-line code-duplication -- two signed-in routes with a Promise.all loader and a BelledLayout shell are the same route shape by mandate: createFileRoute + loader + useLoaderData + shell is exactly what server-functions-are-glue requires a route to be, and the branching that would make them differ is what it forbids
    const [units, bell, hasGarmin] = await Promise.all([
      viewerUnitsQuery(),
      bellStateFn(),
      // Plan 160: the owner's alone; the list itself loads after A1 renders.
      isGarminImportEnabledFn(),
    ]);
    return { units, bell, hasGarmin };
  },
  component: NewRunPage,
});

function NewRunPage() {
  const { units, bell, hasGarmin } = Route.useLoaderData();
  // Round 55 · 183: a Strava reminder's day, carried on to R1's Started.
  const search = Route.useSearch();

  return (
    <BelledLayout {...bell}>
      <DeskSplit rail={undefined}>
        <Page title="Log a run">
          <UploadForm
            upload={startFileImport}
            getOutcome={getImportOutcomeFn}
            retime={retimeRunFn}
            units={units}
            garmin={
              hasGarmin
                ? {
                    picker: getGarminPickerFn,
                    importActivity: importGarminActivityFn,
                  }
                : undefined
            }
          />
          <p className="text-center text-small text-muted wide:text-left">
            No file?{" "}
            <Link
              to="/runs/manual"
              search={search}
              data-target="inline"
              className="font-semibold text-cold-text"
            >
              Enter the run by hand
            </Link>{" "}
            instead.
          </p>
          <ReminderDayLine day={search.date} />
        </Page>
      </DeskSplit>
    </BelledLayout>
  );
}
