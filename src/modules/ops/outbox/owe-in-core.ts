import type { SQL } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import { coreDb, primaryCoreDb } from "../../../env";
import type { OwableMessage } from "./email-message";
import type { PayloadOf } from "./handler";
import {
  outboxInsert,
  outboxInsertWhere,
  oweOutbox,
  settleOutbox,
} from "./outbox";
import { storageHandlers } from "./storage-handlers";

/**
 * `outboxInsert` on the live core database, for a caller's batch. The
 * imports consumer and safety's reports take it as an argument.
 */
export function oweInCore(message: OwableMessage, notBefore?: number) {
  return outboxInsert(coreDb(), oweOutbox(message, notBefore));
}

/**
 * `oweInCore`, owed once for each row of `from.table` that `from.where`
 * matches as the statement runs (`outboxInsertWhere`): for safety's
 * removal requests, whose alerts and receipt land only as the request's
 * own row says.
 */
export function oweInCoreWhere(
  message: OwableMessage,
  from: Readonly<{ table: SQLiteTable; where: SQL }>,
) {
  return outboxInsertWhere(coreDb(), oweOutbox(message), from);
}

/**
 * A run file's deletion for the imports consumer's batch, and the fast
 * path that pays it once the batch has landed (D-116). A delete that
 * fails is reported and left owed, for the daily drain.
 */
export function oweImportFileDeleteInCore(
  payload: PayloadOf<"import_file_delete">,
) {
  const debt = oweOutbox({ kind: "import_file_delete", payload });
  return {
    write: outboxInsert(coreDb(), debt),
    settle: () => settleOutbox(primaryCoreDb(), debt, storageHandlers),
  };
}
