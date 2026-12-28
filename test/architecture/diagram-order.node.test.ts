/**
 * The architecture site reads in an order (#2429): a new view that names no
 * folder, or no place in one, fails here. The rule is in
 * `scripts/diagrams/order.ts`.
 *
 * In the `node` project because the views come from LikeC4, which the
 * workers pool cannot load.
 */
import { describe, expect, it } from "vitest";

import { readViewPlaces } from "../../scripts/diagrams/model";
import { orderProblems, type ViewPlace } from "../../scripts/diagrams/order";

describe("the diagrams' reading order", () => {
  it("places every view, and links to each from the first", async () => {
    const views = await readViewPlaces();

    expect(views.map((view) => view.id)).toContain("logRunStory");
    expect(orderProblems(views)).toStrictEqual([]);
  });

  it("puts the first view first, and the run's journey right after the system", async () => {
    const views = await readViewPlaces();

    expect(
      views
        .filter((view) => /^[12]\./u.test(view.folders[0] ?? ""))
        .map((view) => view.id),
    ).toStrictEqual(["index", "platform", "modules", "logRunStory"]);
  });
});

const LOST = "When a step is lost";

const start: ViewPlace = {
  id: "index",
  folders: ["1. Start"],
  order: 1,
  links: ["story"],
};

/**
A view in its place, reached from `index`, with `changes` on top.
*/
function story(changes: Partial<ViewPlace>): ViewPlace {
  return {
    id: "story",
    folders: ["2. Flows"],
    order: 1,
    links: [],
    ...changes,
  };
}

describe("orderProblems", () => {
  it("passes views in their place, a recovery view reached through its flow", () => {
    expect(
      orderProblems([
        start,
        story({ links: ["storyRecovery"] }),
        story({ id: "storyRecovery", folders: ["2. Flows", LOST] }),
      ]),
    ).toStrictEqual([]);
  });

  it("names a view in no folder, and one with no order", () => {
    expect(orderProblems([start, story({ folders: [] })])).toStrictEqual([
      "story is in no folder",
    ]);
    expect(orderProblems([start, story({ order: undefined })])).toStrictEqual([
      "story has no order",
    ]);
  });

  it("names a group without a number, and two groups with one number", () => {
    expect(orderProblems([start, story({ folders: ["Flows"] })])).toStrictEqual(
      ['story is in "Flows", which is not a numbered group'],
    );
    expect(
      orderProblems([start, story({ folders: ["1. Flows"] })]),
    ).toStrictEqual([
      '"1. Flows" (story) and "1. Start" (index) share a number',
    ]);
  });

  it("names a folder a title's slash made, however deep", () => {
    const said = `inside a group the only folder is "${LOST}" (a "/" in a title makes a folder too)`;

    expect(
      orderProblems([start, story({ folders: ["2. Flows", "Opens"] })]),
    ).toStrictEqual([`story is in "2. Flows / Opens": ${said}`]);
    expect(
      orderProblems([start, story({ folders: ["2. Flows", LOST, "Opens"] })]),
    ).toStrictEqual([`story is in "2. Flows / ${LOST} / Opens": ${said}`]);
  });

  it("names a recovery view beside its flow", () => {
    expect(
      orderProblems([
        start,
        story({ links: ["storyRecovery"] }),
        story({ id: "storyRecovery", order: 2 }),
      ]),
    ).toStrictEqual([`storyRecovery is a recovery view outside "${LOST}"`]);
  });

  it("names two views with one order in one folder, not in two", () => {
    const views = [
      start,
      story({ links: ["other"] }),
      story({ id: "other", folders: ["2. Flows"] }),
    ];

    expect(orderProblems(views)).toStrictEqual([
      "other has order 1, as story does in the same folder",
    ]);
  });

  it("names a view no link reaches from the first", () => {
    expect(
      orderProblems([start, story({}), story({ id: "island", order: 2 })]),
    ).toStrictEqual(["island is not reached from index by links"]);
  });
});
