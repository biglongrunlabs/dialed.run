/**
 * What a test hands a reader to be told the weather could not be read, when
 * the test reads it: the failure fails the test.
 */
export function failsTheTest(error: unknown): never {
  throw error;
}
