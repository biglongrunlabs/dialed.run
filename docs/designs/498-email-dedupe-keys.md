# Design: 498 every email's dedupe key says why it is not sent twice

> #1849. Would have caught #1440 and #1835.

## Problem

An owed email is an outbox row, and its dedupe key stops a second row for the
same thing. That holds only until the first is sent: the drain deletes the row,
and the key is free. A key made of a subject or an hour is then written again by
the next event, and the same email goes twice. That happened to the busy-hour
alert (#1440) and to the intimate-image alert (#1835). Both are fixed on main.

## Approach

One test, `test/ops/email-dedupe-keys.node.test.ts`, beside `still-true`. It
parses `src/` for the two calls every email is owed through (`emailDebt` and
`operatorEmailMessage`) and looks up the key each is given in a table. A key
needs one of three answers:

| answer     | what the test checks                                     | on main |
| ---------- | -------------------------------------------------------- | ------- |
| `minted`   | the named part is in the key                             | 13      |
| `outlives` | the guard's name is in the code of the file the row says | 5       |
| `twice`    | nothing: the row says why a second email is right        | 4       |

A key with no row fails, and so does a row whose key has gone.

**Every key has a row, not only those keyed by a subject or a time.** Whether an
id in a key is the event's own can't be told from the text: `request.id` is, and
`userId` is not. So the row says which.

**The scan reads calls, not key prefixes.** The issue proposed the prefix that
names an email kind. `email_change_taken` names none, and a closure's key is made
in `closureEmailKey`, away from the two places that owe it. A key the test can't
read (a variable) is reported as one.

## Not covered

- Whether a reason is true. Each guard has its own kind's tests.
- The payload a second debt leaves behind while the first is unsent (#1417).
- Outbox rows that are not emails.

## Contract touches

- Schema changes needed: **none**
- New route files: **none**
- New bindings/queues/crons: **none**
- Screens implemented: **none**. No file in `src/` changes.

## Test plan

- node: the table against main, and the scan on written-out calls: a template, an
  operator's email, a named builder, a key it can't read, and no email.

## Issues

- Closes: #1849
