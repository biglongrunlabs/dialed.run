/**
 * A count with its noun, the singular for one: "1 piece", "0 reports". The
 * caller names both forms, so an irregular plural says itself.
 * `test/architecture/counted-plurals.node.test.ts` fails a count written with a
 * fixed plural instead.
 */
export function counted(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}
