/**
 * Shell as text: a workflow's or a script's commands, and each command's
 * words, for the tests that read what CI and the git hooks run. It splits
 * quotes, comments, line continuations and command separators, and expands
 * nothing.
 */

/**
Where one shell command ends and the next begins.
*/
const COMMAND_END = new Set(["|", ";", "&", "(", ")"]);
/**
Is this word from `wordsOf` the end of a command, not a word of one?
*/
export function isCommandEnd(word: string): boolean {
  return COMMAND_END.has(word);
}

const REPO_FLAGS = new Set(["-R", "--repo"]);
const SHELL_QUOTES = new Set(['"', "'"]);
const SPACE = /\s/u;

/**
 * A line's words as a shell would split them: quotes removed, a quoted
 * stretch kept in its word, and each command separator a word of its own.
 */
export function wordsOf(line: string): string[] {
  const words: string[] = [];
  let word = "";
  let quote = "";
  const endWord = (): void => {
    if (word !== "") words.push(word);
    word = "";
  };
  for (const char of line) {
    if (quote !== "") {
      if (char === quote) quote = "";
      else word += char;
    } else if (SHELL_QUOTES.has(char)) {
      quote = char;
    } else if (COMMAND_END.has(char)) {
      endWord();
      words.push(char);
    } else if (SPACE.test(char)) {
      endWord();
    } else {
      word += char;
    }
  }
  endWord();
  return words;
}

/**
 * Each `gh` command in a line, as the words after `gh` up to the end of
 * that command, with a leading repo flag dropped.
 */
export function ghCommandsIn(line: string): string[][] {
  const words = wordsOf(line);
  return words.flatMap((word, index) => {
    if (word !== "gh") return [];
    const after = words.slice(index + 1);
    const end = after.findIndex((next) => COMMAND_END.has(next));
    const command = end === -1 ? after : after.slice(0, end);
    const [first = ""] = command;
    if (REPO_FLAGS.has(first)) return [command.slice(2)];
    return [first.startsWith("--repo=") ? command.slice(1) : command];
  });
}

/**
 * A file's lines as its commands, each with the line it starts on: a line
 * ending in a backslash is joined to the next, and a line that is only a
 * `#` comment is dropped.
 */
export function commandsOf(text: string): { line: number; command: string }[] {
  const commands: { line: number; command: string }[] = [];
  let open: { line: number; command: string } | undefined;
  for (const [index, raw] of text.split("\n").entries()) {
    if (raw.trimStart().startsWith("#")) continue;
    const isContinued = raw.endsWith("\\");
    const piece = isContinued ? raw.slice(0, -1) : raw;
    open =
      open === undefined
        ? { line: index + 1, command: piece }
        : { line: open.line, command: `${open.command} ${piece}` };
    if (isContinued) continue;
    commands.push(open);
    open = undefined;
  }
  return open === undefined ? commands : [...commands, open];
}
