import { describe, expect, it } from "vitest";

import { apiProblemCodes } from "../../src/lib/contracts/api-v1/problems";
import { apiSchemaNames } from "../../src/lib/contracts/api-v1/reads";
import { operationRows } from "../../src/modules/api/operation-rows";
import { openApiDocument } from "../../src/modules/api/openapi";

import {
  closedPlaces,
  documentOf,
  operationsOf,
  reachedFrom,
} from "./openapi-document";

/**
 * The committed `/v1` contract (design 371): `openapi/v1.json` is the
 * operation table's own document, written as the assembler writes it. A
 * row or a schema that changes what the API takes or answers fails here
 * until the file is regenerated with `npm run openapi`, so the change is
 * in the diff a reviewer reads.
 *
 * In workerd: the table reaches `env`, so only this project can load it.
 */

/**
 * The codes the document answers on no row, each with why. A code added
 * to the contract fails the test below until a documented row answers it
 * (its frame's or its own `problems`) or it is listed here.
 */
const answeredOnNoRow = {
  METHOD_NOT_ALLOWED: "asked before any row is matched, so no row answers it",
  EMAIL_UNCONFIRMED: "verifiedUserId's refusal; no row names that gate",
  FORBIDDEN: "verifiedUserId's refusal; no row names that gate",
} as const satisfies Readonly<Record<string, string>>;

/**
The table's document, over the names its rows were built with.
*/
function tableDocument() {
  const names = apiSchemaNames();
  return documentOf(operationRows(names), names);
}

describe("the committed /v1 contract", () => {
  it("is the operation table's document", async () => {
    const names = apiSchemaNames();
    const document = openApiDocument(operationRows(names), names);
    const written = `${JSON.stringify(document, undefined, 2)}\n`;

    await expect(written).toMatchFileSnapshot("../../openapi/v1.json");
  });

  it("answers nothing a later deploy's answer would be refused at", () => {
    const document = tableDocument();
    const answers = operationsOf(document).map(({ responses }) => responses);
    const answered = reachedFrom(answers, document);

    expect(Object.keys(answered)).toContain("AddClosetPiece");
    expect(closedPlaces(answered)).toStrictEqual([]);
  });

  it("holds no component that both an answer and a body use, nor one neither does", () => {
    const document = tableDocument();
    const operations = operationsOf(document);
    const answered = Object.keys(
      reachedFrom(
        operations.map(({ responses }) => responses),
        document,
      ),
    );
    const sent = Object.keys(
      reachedFrom(
        operations.map(({ requestBody }) => requestBody),
        document,
      ),
    );

    expect(sent).toContain("AddClosetPieceBodyGarmentTop");
    expect(sent.filter((name) => answered.includes(name))).toStrictEqual([]);
    expect(new Set([...answered, ...sent])).toStrictEqual(
      new Set(Object.keys(document.components.schemas)),
    );
  });

  it("answers every problem code on some row, or lists it as no row's", () => {
    const answered = operationsOf(tableDocument())
      .flatMap(({ responses }) => Object.entries(responses))
      .filter(([status]) => Number(status) >= 400)
      .flatMap(([, { description }]) => description.split(", "));
    const unanswered = Object.keys(answeredOnNoRow);

    expect(answered.filter((code) => unanswered.includes(code))).toStrictEqual(
      [],
    );
    expect(new Set([...answered, ...unanswered])).toStrictEqual(
      new Set(apiProblemCodes),
    );
  });
});
