/**
 * The table the Worker answers from: `operation-rows.ts`, built once.
 */
import { operationRows } from "./operation-rows";
import type { Operation } from "./operations";

const table: { rows?: readonly Operation[] } = {};

export function operations(): readonly Operation[] {
  table.rows ??= operationRows();
  return table.rows;
}
