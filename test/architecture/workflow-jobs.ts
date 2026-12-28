/**
 * A workflow file as its jobs, read as text: no YAML parser is a direct
 * dependency here, and every workflow is written in one layout (`actionlint`
 * reads the rest).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const WORKFLOWS = ".github/workflows";

// fallow-ignore-next-line code-duplication -- two small interfaces, a workflow's jobs and closet's PairWith, that look alike only as lists of fields
export interface WorkflowJob {
  readonly name: string;
  /**
  The job's own lines, comments dropped.
  */
  readonly lines: readonly string[];
}

export interface Workflow {
  readonly file: string;
  /**
  The lines above `jobs:`, comments dropped.
  */
  readonly head: readonly string[];
  readonly jobs: readonly WorkflowJob[];
}

export function readWorkflow(file: string, text: string): Workflow {
  const lines = text
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.trimStart().startsWith("#"));
  const start = lines.indexOf("jobs:");
  if (start === -1) throw new Error(`${file} has no jobs`);
  const jobs: { name: string; lines: string[] }[] = [];
  const below = lines.slice(start + 1);
  for (const line of below) {
    const name = /^ {2}([\w-]+):\s*$/u.exec(line)?.[1];
    if (name === undefined) jobs.at(-1)?.lines.push(line);
    else jobs.push({ name, lines: [] });
  }
  return { file, head: lines.slice(0, start), jobs };
}

/**
Every workflow in the repository.
*/
export function workflowsOnDisk(): Workflow[] {
  return readdirSync(WORKFLOWS)
    .filter((name) => name.endsWith(".yml"))
    .map((name) =>
      readWorkflow(name, readFileSync(path.join(WORKFLOWS, name), "utf8")),
    );
}

/**
 * The value a key holds at this indent, its block's lines joined by spaces:
 * `if: >-` over three lines is one string, and `concurrency:` is its keys.
 */
export function valueOf(
  lines: readonly string[],
  indent: number,
  key: string,
): string | undefined {
  const opening = `${" ".repeat(indent)}${key}:`;
  const at = lines.findIndex(
    (line) => line === opening || line.startsWith(`${opening} `),
  );
  if (at === -1) return undefined;
  const after = lines.slice(at + 1);
  const end = after.findIndex((line) => line.search(/\S/u) <= indent);
  const block = end === -1 ? after : after.slice(0, end);
  const own = (lines[at] ?? "").slice(opening.length).trim();
  return [own.replace(/^[>|]-?$/u, ""), ...block.map((line) => line.trim())]
    .filter((part) => part !== "")
    .join(" ");
}
