import { NotFoundError } from "../../../lib/errors";

/**
 * The Desk's door (D-35): an operator gets in, anyone else gets not-found,
 * never a 403, because a refusal would confirm to a stranger that there is
 * something here to refuse.
 *
 * Its own file, importing nothing server-side, because `/desk`'s layout
 * route calls it in `beforeLoad`, which puts every page under it behind it.
 * It decides what renders, not what a direct call may do: each page's server
 * functions still check `requireAdmin`.
 */
export function operatorOrNotFound(access: { readonly operator: boolean }) {
  if (!access.operator) throw new NotFoundError();
}
