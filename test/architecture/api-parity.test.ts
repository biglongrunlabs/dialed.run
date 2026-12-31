import { describe, expect, it } from "vitest";

import { operations } from "../../src/modules/api/operation-table";
import { OPERATION_MIRRORS } from "./api-parity-lists";

/**
 * The parity gate's live half (design 370, #1797): the table the Worker
 * answers from has exactly the operations the lists name. The rest of the
 * gate, `api-parity.node.test.ts`, holds the same lists to the operations'
 * source, so the two read one table.
 *
 * In Workers because the operations need its bindings.
 */
describe("the running operation table", () => {
  it("holds exactly the operations OPERATION_MIRRORS names", () => {
    const ids = operations()
      .map(({ id }) => id)
      .toSorted((a, b) => a.localeCompare(b));
    expect(ids).toStrictEqual(
      Object.keys(OPERATION_MIRRORS).toSorted((a, b) => a.localeCompare(b)),
    );
  });
});
