import { redirect } from "@tanstack/react-router";

import { returnPathSchema } from "../../lib/return-path";

/**
 * Where log-in and sign-up send a runner who is already signed in and has
 * no way back to go to (#1386): straight to the feed, the app itself.
 * Not home, where a fresh sign-in lands (`landingAfterSignIn`): home's
 * signed-in face is one more press to the feed.
 */
const SIGNED_IN_LANDING = "/feed";

/**
 * Log-in's and sign-up's first decision (#1386): a runner already signed
 * in goes on to the `redirect` they carried, or the feed.
 *
 * The carried path is parsed again here, at the point of use, because
 * this is where the runner is sent: a hostile one falls back to the feed.
 *
 * **On arrival only**: the log-in form's success invalidates the router,
 * which runs this again on the same page (`stay`), now signed in, and
 * where a fresh sign-in lands is the form's to decide (`googleReturn`'s
 * `callbackURL`).
 */
export async function onIfSignedIn(
  ask: () => Promise<Readonly<{ signedIn: boolean }>>,
  {
    cause,
    search,
  }: Readonly<{
    cause: "enter" | "preload" | "stay";
    search: Readonly<{ redirect?: string | undefined }>;
  }>,
): Promise<void> {
  if (cause === "stay") return;
  const { signedIn } = await ask();
  if (!signedIn) return;
  const parsed = returnPathSchema().safeParse(search.redirect);
  redirect({
    href: parsed.success ? parsed.data : SIGNED_IN_LANDING,
    throw: true,
  });
}
