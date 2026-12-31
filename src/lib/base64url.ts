/**
 * `bytes` in base64url (RFC 4648 §5), unpadded: what a link, a token and an
 * `ETag` can carry with nothing escaped.
 */
export function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCodePoint(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
