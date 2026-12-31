type Wrap = (value: string, type: string) => string;

/**
 * Every way to write a value that leaves it as it is, for probes: a rule
 * gives each the answer it gives the bare value (#2440). `isWrapper` in
 * `eslint/typed.ts` is the list the rules read.
 */
export const WRAPPINGS: readonly (readonly [string, Wrap])[] = [
  ["(x)", (value) => `(${value})`],
  ["x!", (value) => `(${value})!`],
  ["x as T", (value, type) => `(${value} as ${type})`],
  ["x satisfies T", (value, type) => `(${value} satisfies ${type})`],
];
