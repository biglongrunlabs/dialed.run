import { Link } from "@tanstack/react-router";
import type { JSX } from "react";

import { Icon } from "../../../ui";

/**
 * The way back to the closet, on garment detail, F and Edit. Exact matching,
 * or Link marks its prefix match as current and a screen reader hears
 * "current page" on a link that leaves it.
 */
export function BackToCloset(): JSX.Element {
  return (
    <Link
      to="/closet"
      activeOptions={{ exact: true }}
      className="target inline-flex items-center gap-2 self-start text-body text-quiet no-underline"
    >
      <Icon name="back" />
      Closet
    </Link>
  );
}
