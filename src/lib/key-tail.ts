/**
 * What a stored object's key ends with, after its last `/`: the id both
 * photo families mint and put last (`./garment-photo-key`,
 * `./entry-photo-key`).
 */
export function keyTail(key: string): string {
  return key.slice(key.lastIndexOf("/") + 1);
}
