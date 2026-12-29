import { useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { z } from "zod";

import { themeChoiceSchema } from "../lib/contracts";
import { applyTheme, followOtherTabs } from "../lib/browser/theme";

/**
 * The account's theme over the device's. The root's answer carries it
 * (`modules/account/theme-answer`), and signed out it is always the system.
 *
 * An open-web page does not ask who is signed in, so there is no theme and the
 * device keeps what it has: that page is the same for every viewer.
 *
 * Parsed, because a match's loader data is `unknown` here.
 */
const rootMatchSchema = z.object({
  loaderData: z.object({ theme: themeChoiceSchema() }),
});

export function ThemeSync(): undefined {
  const [root] = useRouterState({ select: (state) => state.matches });
  const parsed = rootMatchSchema.safeParse(root);
  const theme = parsed.success ? parsed.data.loaderData.theme : undefined;
  useEffect(() => {
    if (theme !== undefined) applyTheme(theme);
    return followOtherTabs();
  }, [theme]);
}
