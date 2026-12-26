/**
 * Name and value pairs as a row's schema reads them (a query's, a form's):
 * a name given once is its value, one given more than once is every
 * value, in order, so a schema that wants one refuses it.
 */
export function byName<Value extends string | File>(
  pairs: Iterable<readonly [string, Value]>,
): Record<string, Value | Value[]> {
  // A Map, not an object: a parameter named `constructor` or `__proto__`
  // is a caller's word, never a property the object already has.
  // A repeat is pushed onto its name's array, never copied: a name
  // repeated n times costs n, not n² (second-model review, PR 2).
  const read = new Map<string, Value | Value[]>();
  for (const [name, value] of pairs) {
    const seen = read.get(name);
    if (seen === undefined) read.set(name, value);
    else if (Array.isArray(seen)) seen.push(value);
    else read.set(name, [seen, value]);
  }
  return Object.fromEntries(read);
}
