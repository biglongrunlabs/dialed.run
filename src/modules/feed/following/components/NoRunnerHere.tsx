import { COLUMN, PhoneBell } from "../../../../ui";
import { BackToFeed } from "./BackToFeed";

/**
 * A deleted account's old handle (decision D-82, owner 2026-09-29), and
 * since round 28 #11 one nobody held or nobody may be shown: neutral — it
 * says neither that the account was deleted, nor renamed, nor removed,
 * nor that it never existed.
 */
export const RUNNER_GONE = "This runner isn't here.";

/**
 * A handle with nobody behind it to show: the sentence, as the page's h1, and
 * the way back (round 28 #11).
 *
 * Its own file because the profile H draws instead has its own h1, and the
 * route's h1 scan reads source, so it would count both
 * (`AN_ALTERNATIVE_SCREEN` in test/architecture/headings.ts).
 */
export function NoRunnerHere({ children }: Readonly<{ children: string }>) {
  return (
    <div className={`${COLUMN} flex flex-col gap-6 px-5 pt-6 wide:px-0`}>
      <div className="flex items-center justify-between">
        <BackToFeed />
        <PhoneBell />
      </div>
      <h1 data-part="no-runner" className="m-0 text-lead">
        {children}
      </h1>
    </div>
  );
}
