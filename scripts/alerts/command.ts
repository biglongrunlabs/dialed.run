/**
 * Runs a command for `npm run alerts`. What the command printed is alert
 * data, so a failure carries what it said on `stderr` and nothing it had
 * already printed: Node writes out every property of an error nobody caught.
 */
import { execFile } from "node:child_process";

export class CommandError extends Error {
  override readonly name = "CommandError";

  constructor(
    message: string,
    readonly stderr: string,
  ) {
    super(message);
  }
}

/**
What `command` prints, or a `CommandError` when it fails.
*/
export function outputOf(
  command: string,
  args: readonly string[],
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { maxBuffer: 256 * 1024 * 1024, timeout: 120_000 },
      (error, stdout, stderr) => {
        if (error === null) resolve(stdout);
        else reject(new CommandError(error.message, stderr));
      },
    );
  });
}
