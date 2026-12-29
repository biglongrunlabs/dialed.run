import { purgePublicPagesFor } from "../../ops/public-web";
import { changePieces } from "../attach";

/**
 * A kit's pieces changed (Change pieces), and the runner's public pages
 * told: the one body the web's save and the app's both press.
 */
export async function savePieces(
  input: Parameters<typeof changePieces>[0],
): Promise<void> {
  await changePieces(input, purgePublicPagesFor(input.userId));
}
