import type { JSX, ReactNode } from "react";

import { Mono, OnboardingProgress } from "../../../../ui";
import type { RenameNotice } from "../username";

/*
 * Apart from `HandleForm.tsx` because Settings › Username renders the form
 * under its own h1, and `one-h1-per-route` counts headings file by file
 * along the imports. So O0's two heads are one heading whose words change.
 */

/**
 * Why a moderator renamed the runner, in the sentence round 27 #16 draws:
 * the fixed list's reason ("Offensive or sexual") read mid-sentence.
 */
export function renamedLine(notice: RenameNotice): string {
  const reason = `${notice.reason.charAt(0).toLowerCase()}${notice.reason.slice(1)}`;
  return `@${notice.previous} broke the rules on names: ${reason}. For now you're @${notice.current}. Your runs and closet haven't changed.`;
}

/**
 * O0's head. With a `notice` it is the re-pick a moderator's rename owes,
 * which swaps both the kicker and the question.
 */
export function HandleStep({
  notice,
  children,
}: Readonly<{
  notice?: RenameNotice | undefined;
  children: ReactNode;
}>): JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        {notice === undefined ? (
          <OnboardingProgress at="handle" />
        ) : (
          <Mono step="xs" className="text-cold-text">
            Username changed by a moderator
          </Mono>
        )}
        <h1 className="m-0 font-display text-display uppercase">
          {notice === undefined
            ? "What should runners call you?"
            : "Pick a new username"}
        </h1>
      </div>
      {notice === undefined ? undefined : (
        <p className="m-0 text-body">{renamedLine(notice)}</p>
      )}
      {children}
    </div>
  );
}
