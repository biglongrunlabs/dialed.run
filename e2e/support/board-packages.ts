import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);

/**
 * The three files a design board loads from unpkg as it boots, each from
 * the installed package that holds it (#2438). They are test-only
 * dependencies under names of their own (`board-react` is React 18), so
 * the app's React and theirs never meet.
 *
 * The addresses are the ones `design/support.js` asks for;
 * `test/e2e-support/board-packages.node.test.ts` holds this table, and
 * each file's hash, to that script.
 */
const BOARD_FILES: Readonly<
  Record<string, { readonly manifest: () => string; readonly file: string }>
> = {
  "https://unpkg.com/react@18.3.1/umd/react.production.min.js": {
    manifest: () => require.resolve("board-react/package.json"),
    file: "umd/react.production.min.js",
  },
  "https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js": {
    manifest: () => require.resolve("board-react-dom/package.json"),
    file: "umd/react-dom.production.min.js",
  },
  "https://unpkg.com/@babel/standalone@7.29.0/babel.min.js": {
    manifest: () => require.resolve("board-babel/package.json"),
    file: "babel.min.js",
  },
};

/**
 * The installed file for one of a board's addresses, or `undefined` for
 * an address no package here answers. Found by the package's manifest,
 * since React's `exports` names no `umd` file.
 */
export function boardFile(url: string): string | undefined {
  const entry = BOARD_FILES[url];
  return entry === undefined
    ? undefined
    : path.join(path.dirname(entry.manifest()), entry.file);
}
