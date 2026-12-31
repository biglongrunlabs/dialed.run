import { describe, expect, it } from "vitest";
import { z } from "zod";

import { operationRows } from "../../src/modules/api/operation-rows";
import type { Operation } from "../../src/modules/api/operations";

import { corpusInputs } from "./validation-corpus/cases";
import type { CorpusInput, CorpusPart } from "./validation-corpus/input";

/**
 * `openapi/validation-corpus.json` (design 385, the iOS plan's S-26): each
 * authored input with the verdict of the schema that reads it, for the
 * Swift client's tests to replay, so the two agree on what a runner may
 * send. An input's `issues` are what the API's 400 lists for it, each a
 * path and zod's code, and an accepted input has none.
 *
 * A schema whose rule moves fails here until `npm run openapi` writes the
 * file again, so the new verdict is in the diff. A row the app can call
 * fails here until every member it takes has an input that is refused, a
 * photo's form aside.
 */

const PARTS = ["query", "body"] as const satisfies readonly CorpusPart[];

/**
 * The rows the app calls. A personal token's rows are not among
 * them: the app holds a session, and sends none of what they take.
 */
function appRows(): readonly Operation[] {
  return operationRows().filter(({ scheme }) => scheme !== "apiToken");
}

/**
How a path writes any of a list's items.
*/
const ITEM = "*";

/**
 * Every member a schema takes, by its path from `at`: an object's, those
 * inside them, a list's items, and what any option of a union takes.
 */
function membersUnder(node: unknown, at: readonly string[]): readonly string[] {
  const schema = jsonSchemaNode.safeParse(node);
  if (!schema.success) return [];
  const { properties = {}, items, anyOf = [], oneOf = [] } = schema.data;
  return [
    ...Object.entries(properties).flatMap(([name, member]) => [
      [...at, name].join("."),
      ...membersUnder(member, [...at, name]),
    ]),
    ...(items === undefined
      ? []
      : [[...at, ITEM].join("."), ...membersUnder(items, [...at, ITEM])]),
    ...[...anyOf, ...oneOf].flatMap((option) => membersUnder(option, at)),
  ];
}

const jsonSchemaNode = z.object({
  properties: z.record(z.string(), z.unknown()).optional(),
  items: z.unknown().optional(),
  anyOf: z.array(z.unknown()).optional(),
  oneOf: z.array(z.unknown()).optional(),
});

/**
 * The members a part of a row takes: none for a part it does not read, and
 * none for a form, whose file JSON cannot hold.
 */
function membersOf(row: Operation, part: CorpusPart): readonly string[] {
  if (part === "body" && row.files !== undefined) return [];
  const schema = row[part];
  if (schema === undefined) return [];
  const written = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
  });
  return [...new Set(membersUnder(written, []))];
}

function issuesOf(row: Operation, { part, input }: CorpusInput) {
  const issues = row[part]?.safeParse(input).error?.issues ?? [];
  return issues.map(({ path, code }) => ({ path: path.map(String), code }));
}

/**
The corpus' entry for a row: every input written for it, judged.
*/
function judged(row: Operation) {
  return (corpusInputs[row.id] ?? []).map((given) => ({
    ...given,
    issues: issuesOf(row, given),
  }));
}

/**
 * What the corpus is missing for a row: a part that takes members and has
 * no accepted input, or none refused for a member it does not name; and a
 * member no refused input is about.
 */
function gapsIn(row: Operation): readonly string[] {
  return PARTS.flatMap((part) => {
    const members = membersOf(row, part);
    if (members.length === 0) return [];
    const given = judged(row).filter((entry) => entry.part === part);
    const issues = given.flatMap((entry) => entry.issues);
    const isAccepted = given.some((entry) => entry.issues.length === 0);
    const isClosed = issues.some(({ code }) => code === "unrecognized_keys");
    const refused = new Set(
      issues.map(({ path }) =>
        path.map((step) => (/^\d+$/.test(step) ? ITEM : step)).join("."),
      ),
    );
    return [
      ...(isAccepted ? [] : ["accepted"]),
      ...(isClosed ? [] : ["unrecognized_keys"]),
      ...members.filter((member) => !refused.has(member)),
    ].map((gap) => `${row.id} ${part}: ${gap}`);
  });
}

describe("the committed validation corpus", () => {
  it("is each authored input with its schema's verdict", async () => {
    const rows = appRows();
    const operations = Object.fromEntries(
      Object.keys(corpusInputs).map((id) => {
        const row = rows.find((candidate) => candidate.id === id);
        if (row === undefined) throw new Error(`the app has no row ${id}`);
        return [id, judged(row)];
      }),
    );
    const written = `${JSON.stringify({ operations }, undefined, 2)}\n`;

    await expect(written).toMatchFileSnapshot(
      "../../openapi/validation-corpus.json",
    );
  });

  it("has an input either side of every member the app can send", () => {
    expect(appRows().flatMap((row) => gapsIn(row))).toStrictEqual([]);
  });

  it("sends no input to a part its row does not read", () => {
    const rows = appRows();
    const unread = Object.entries(corpusInputs).flatMap(([id, inputs]) => {
      const row = rows.find((candidate) => candidate.id === id);
      return inputs
        .filter(({ part }) => row?.[part] === undefined)
        .map(({ name }) => `${id}: ${name}`);
    });

    expect(unread).toStrictEqual([]);
  });

  it("names each of a row's inputs once", () => {
    for (const inputs of Object.values(corpusInputs)) {
      const names = inputs.map(({ name }) => name);

      expect(new Set(names).size).toBe(names.length);
    }
  });
});
