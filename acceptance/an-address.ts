const OCTET = 256;

/**
Addresses in the range kept for tests (RFC 2544).
*/
function* testAddresses(): Generator<string, never> {
  for (let made = 1; ; made += 1) {
    const third = Math.floor(made / OCTET) % OCTET;
    yield `198.18.${String(third)}.${String(made % OCTET)}`;
  }
}

const addresses = testAddresses();

/**
 * An address nothing in this isolate has signed in from: sign-ins are
 * limited for each address, so two that share one can be refused together.
 */
export function anAddress(): string {
  return addresses.next().value;
}
