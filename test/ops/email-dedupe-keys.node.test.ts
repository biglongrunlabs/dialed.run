/**
 * **An email about one thing goes once** (#1849). An outbox row's dedupe
 * key stops a second row only while the first is still there: the drain
 * deletes a row it has sent, and the key is free again. So every key an
 * email is owed under says here why the next event does not send it twice:
 *
 * - `minted`: a part of the key is this event's own (an id it writes, the
 *   moment of a write that lands once), so no later event has the key;
 * - `outlives`: the key names a subject or a stretch of time, and a row
 *   that stays after the send stops the second. The row names the file and
 *   the name in its code that reads or writes it;
 * - `twice`: a second email under the key is right, and why.
 *
 * It fails on a key with no row, and on a row whose key, part or guard is
 * gone. Read from the two calls every email is owed through; whether the
 * reason is true is for the reader, with that kind's own tests.
 *
 * Whether an owed email is still true at the send is `still-true.test.ts`.
 *
 * In the `node` project because it parses `src/` from disk.
 */
import { globSync, readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { isInstrumented, withoutComments } from "../architecture/source-text";

type Why =
  | { readonly minted: string; readonly by: string }
  | {
      readonly outlives: string;
      readonly in: string;
      readonly named: string;
    }
  | { readonly twice: string };

/**
Each file that owes an email, and each key in it as the code writes it.
*/
const KEYS: Readonly<Record<string, Readonly<Record<string, Why>>>> = {
  "src/modules/auth/api-tokens/create.ts": {
    "`api_token_created:${token.id}`": {
      minted: "token.id",
      by: "the token this batch writes",
    },
  },
  "src/modules/account/access/invites.ts": {
    "`invite:${code}`": { minted: "code", by: "the code this batch writes" },
  },
  "src/modules/account/data/deletion.ts": {
    "`deletion_scheduled:${userId}:${String(purgeAfter)}`": {
      twice:
        "a runner who asks again is told the same day again, up to the deletion-notice limit",
    },
  },
  "src/modules/account/data/deletion-link.ts": {
    "`deletion_scheduled:${userId}:${String(purgeAfter)}`": {
      minted: "String(purgeAfter)",
      by: "the batch that spends the link, which lands once",
    },
    "closureEmailKey(userId, now)": {
      minted: "now",
      by: "the closure this batch writes at that moment",
    },
  },
  "src/modules/account/export-build/export-build.ts": {
    "`export_ready:${exportId}`": {
      minted: "exportId",
      by: "the export, made ready once",
    },
  },
  "src/modules/account/verification/verification.ts": {
    "`email_changed:${link.userId}:${String(now)}`": {
      minted: "String(now)",
      by: "the batch that spends the link, which lands once",
    },
    "`email_change_taken:${userId}:${newUlid()}`": {
      minted: "newUlid()",
      by: "each ask, which the change limit counts",
    },
  },
  "src/modules/feed/moderation/garment-moderation.ts": {
    "`content_removed:garment:${photoKey}`": {
      twice:
        "a key is one upload's and a removal deletes the photo, so a second email is about another photo",
    },
  },
  "src/modules/feed/moderation/moderation.ts": {
    "`content_removed:${input.subjectType}:${input.subjectId}`": {
      twice:
        "a removed subject answers already_removed, so a second email follows only a restore and a new removal",
    },
  },
  "src/modules/feed/moderation/removal-requests.ts": {
    "`removal_request_decided:${request.id}`": {
      minted: "request.id",
      by: "the request, decided once",
    },
  },
  "src/modules/ops/daily/digest-email.ts": {
    "`digest:${template.day}:${userId}`": {
      outlives: "cron_checkpoints, the digest's day",
      in: "src/modules/ops/daily/digest-email.ts",
      named: "claimDayStatement(db, DIGEST_OWED",
    },
  },
  "src/modules/ops/daily/removal-reminders.ts": {
    "`removal_reminder:${removal.key}:${userId}`": {
      outlives: "cron_checkpoints, how far the reminders have read",
      in: "src/modules/ops/daily/removal-reminders.ts",
      named: "cronName: REMOVAL_REMINDERS",
    },
    "`removal_reminder_summary:${String(now)}:${userId}`": {
      minted: "String(now)",
      by: "the firing that moves the reminders' mark, once",
    },
  },
  "src/modules/runs/strava/deauthorize.ts": {
    "`strava_disconnected:${userId}:${String(at)}`": {
      minted: "String(at)",
      by: "the delete of the connection, which lands once",
    },
  },
  "src/modules/runs/strava/reminder-email.ts": {
    "`run_reminder:${landing.userId}:${today}`": {
      outlives: "reminder_email_days",
      in: "src/modules/runs/strava/reminder-email.ts",
      named: ".insert(reminderEmailDays)",
    },
  },
  "src/modules/safety/reports/reports.ts": {
    "`removal_due:${subjectType}:${subjectId}:${userId}`": {
      outlives: "review_queue, the subject's undecided row",
      in: "src/modules/safety/reports/reports.ts",
      named: "earlier?.isAlerted !== true",
    },
  },
  "src/modules/safety/runners/bans.ts": {
    "`account_reopened:${userId}`": {
      twice:
        "owed only where a closure is lifted, so a second email follows a second closure",
    },
    "closureEmailKey(input.userId, bannedAt)": {
      minted: "bannedAt",
      by: "the closure, whose banned_at a second press leaves",
    },
  },
  "src/modules/safety/takedowns/takedown-requests.ts": {
    "`removal_request_received:${request.id}`": {
      minted: "request.id",
      by: "the request this batch writes",
    },
    "`removal_requested:${request.id}:${userId}`": {
      minted: "request.id",
      by: "the request this batch writes",
    },
    "`takedown_valve:${hour}:${userId}`": {
      outlives: "rate_limits, one alert an hour for each operator",
      in: "src/modules/safety/takedowns/takedown-requests.ts",
      named: '"takedown-valve"',
    },
  },
};

/**
The two makers every email is owed through, each given its key third.
*/
const MAKERS = new Set(["emailDebt", "operatorEmailMessage"]);
const KEY_AT = 2;

interface OwedKey {
  readonly text: string;
  /**
  What the key is made of: a template's `${}`s, or a builder's arguments.
  */
  readonly parts: readonly string[];
}

/**
 * The key a call is given: the template in its options, or the options as a
 * named builder makes them. Anything else is no key this can read, and is
 * reported as one.
 */
function keyOf(call: ts.CallExpression): OwedKey {
  const argument = call.arguments[KEY_AT];
  const key =
    argument !== undefined && ts.isObjectLiteralExpression(argument)
      ? argument.properties.find(
          (property): property is ts.PropertyAssignment =>
            ts.isPropertyAssignment(property) &&
            property.name.getText() === "dedupeKey",
        )?.initializer
      : argument;
  if (key !== undefined && ts.isTemplateExpression(key)) {
    return {
      text: key.getText(),
      parts: key.templateSpans.map((span) => span.expression.getText()),
    };
  }
  if (key !== undefined && ts.isCallExpression(key)) {
    return {
      text: key.getText(),
      parts: key.arguments.map((part) => part.getText()),
    };
  }
  return { text: `unread: ${call.getText()}`, parts: [] };
}

function keysIn(source: string): readonly OwedKey[] {
  const file = ts.createSourceFile(
    "scanned.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const found: OwedKey[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && MAKERS.has(node.expression.getText())) {
      found.push(keyOf(node));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const sources = new Map(
  globSync("src/**/*.{ts,tsx}").map((path) => [
    path,
    readFileSync(path, "utf8"),
  ]),
);

function isRead(path: string): boolean {
  // A mutation run's rewrite of a file is not what a person wrote.
  return !isInstrumented(sources.get(path) ?? "");
}

const owed = [...sources].flatMap(([path, source]) =>
  isRead(path)
    ? keysIn(source).map((key) => ({
        ...key,
        path,
        why: KEYS[path]?.[key.text],
      }))
    : [],
);

const rows = Object.entries(KEYS)
  .filter(([path]) => isRead(path))
  .flatMap(([path, keys]) =>
    Object.entries(keys).map(([text, why]) => ({ path, text, why })),
  );

describe("an email's dedupe key", () => {
  it("says why the next event does not send it twice", () => {
    expect(
      owed
        .filter(({ why }) => why === undefined)
        .map(({ path, text }) => `${path}: ${text}`),
      "add a row to KEYS: what the key's event mints, the guard that outlives the send, or why a second email is right",
    ).toEqual([]);
  });

  it("has no row left behind", () => {
    expect(
      rows
        .filter(({ path, text }) =>
          owed.every((key) => key.path !== path || key.text !== text),
        )
        .map(({ path, text }) => `${path}: ${text}`),
    ).toEqual([]);
  });

  it("holds the part its row says is minted", () => {
    expect(
      owed.filter(
        ({ why, parts }) =>
          why !== undefined && "minted" in why && !parts.includes(why.minted),
      ),
    ).toEqual([]);
  });

  it("has the guard its row names in the code", () => {
    expect(
      rows.filter(
        ({ why }) =>
          "outlives" in why &&
          isRead(why.in) &&
          !withoutComments(sources.get(why.in) ?? "").includes(why.named),
      ),
    ).toEqual([]);
  });
});

describe("the scan", () => {
  it.each([
    [
      "a template in the options",
      "emailDebt(receipt, email, { dedupeKey: `digest:${day}:${userId}` });",
      [{ text: "`digest:${day}:${userId}`", parts: ["day", "userId"] }],
    ],
    [
      "an operator's email",
      "operatorEmailMessage(receipt, email, `digest:${day}`, {});",
      [{ text: "`digest:${day}`", parts: ["day"] }],
    ],
    [
      "a named builder",
      "emailDebt(receipt, email, closureEmailKey(userId, now));",
      [{ text: "closureEmailKey(userId, now)", parts: ["userId", "now"] }],
    ],
    [
      "a key it cannot read, which no row can answer for",
      "emailDebt(r, e, { dedupeKey: key });",
      [{ text: "unread: emailDebt(r, e, { dedupeKey: key })", parts: [] }],
    ],
    ["no email", "enqueue({ dedupeKey: `import:${id}` });", []],
  ])("reads %s", (_, source, keys) => {
    expect(keysIn(source)).toEqual(keys);
  });
});
