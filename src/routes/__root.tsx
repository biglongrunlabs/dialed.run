import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";

import appCss from "../styles.css?url";

import { THEME_HEAD_SCRIPT } from "../lib/browser/theme";
import { ZONE_HEAD_SCRIPT } from "../lib/browser/time-zone";
import { ZOD_JITLESS_SCRIPT } from "../lib/browser/zod-jitless";
import { signedInOffTheOpenWeb } from "../lib/open-web";
import { confirmEmailOnRefusal } from "../modules/account/verification/components/ConfirmEmailSheet";
import {
  handleGateQuery,
  ownAccountQuery,
  ownThemeQuery,
  resendConfirmationFn,
} from "../modules/account/functions";
import { gateOnHandle, withOwnTheme } from "../modules/account/client";
import { SITE_LINKS, SITE_META } from "../modules/ops/client";
import { AccountWatch } from "../modules/auth/components/AccountWatch";
import { signedInQuery } from "../modules/auth/functions";
import { Devtools } from "../ui/Devtools";
import { SessionLapseAnswer } from "../ui/session-lapse";
import { TermsRefusalAnswer } from "../ui/terms-refusal";
import { ThemeSync } from "../ui/ThemeSync";
import { UnconfirmedRefusalAnswer } from "../ui/unconfirmed-refusal";
import { VitalsReporter } from "../ui/VitalsReporter";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: "utf8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
      {
        title: "[dialed.run]",
      },
      // Description, preview card, icons' colour and the noindex default
      // (OPS-9): one list, where a test can read it.
      ...SITE_META,
    ],
    links: [
      ...SITE_LINKS,
      /*
       * The three latin faces, preloaded: a `@font-face` file is otherwise
       * requested only once the app CSS is parsed and something is laid out
       * in it, and all three paint above the fold on nearly every screen.
       * `latin-ext` is left out, because a preloaded font a page never uses
       * is a console warning and wasted bandwidth.
       *
       * `display=swap` is deliberate: `optional` would drop the brand face
       * entirely on a slow connection.
       *
       * `crossOrigin` is required even same-origin: without it the preload
       * is fetched in a different mode than the font loader asks for, and
       * the browser downloads the file twice.
       *
       * Spelled out rather than mapped, because a route file may not
       * `.map(` (`server-functions-are-glue`).
       */
      {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: "/fonts/archivo-variable-latin.woff2",
        crossOrigin: "anonymous",
      },
      {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: "/fonts/archivo-black-latin.woff2",
        crossOrigin: "anonymous",
      },
      {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: "/fonts/ibm-plex-mono-400-latin.woff2",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
    ],
    // Before any module runs: zod's JIT off, so its probe is not a CSP
    // report on every page view; the device's theme, for the first paint;
    // its zone in a cookie, for the server until the runner sets a place.
    scripts: [
      { children: ZOD_JITLESS_SCRIPT },
      { children: THEME_HEAD_SCRIPT },
      { children: ZONE_HEAD_SCRIPT },
    ],
  }),
  // O0 before anything else, on every navigation (round 26 #7): the one
  // place no sign-in redirect, bookmark or typed URL can go around. The
  // browser asks the server once a session, not once a page (gateOnHandle).
  beforeLoad: async ({ location }) => {
    await gateOnHandle({
      ask: handleGateQuery,
      pathname: location.pathname,
      href: location.href,
      isInBrowser: typeof document !== "undefined",
    });
  },
  // Whether anyone is signed in, kept until a sign-in or a sign-out
  // invalidates it. Never asked on the open web: a public page is the same
  // for every viewer, so nothing about this one may reach its markup.
  loader: ({ location }) =>
    signedInOffTheOpenWeb(
      location.pathname,
      withOwnTheme(signedInQuery, ownThemeQuery),
    ),
  staleTime: Infinity,
  shellComponent: RootDocument,
});

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="bg-ground font-sans text-ink antialiased">
        {/* A refusal for being behind on the terms opens the prompt, from
            any form, control or loader under here (decision D-96); one for
            an unconfirmed address opens "Confirm your email first" (D-113);
            a carrying form's lapsed session goes to log-in (Au7). */}
        <TermsRefusalAnswer>
          <UnconfirmedRefusalAnswer
            gate={confirmEmailOnRefusal(ownAccountQuery, resendConfirmationFn)}
          >
            <SessionLapseAnswer>{children}</SessionLapseAnswer>
          </UnconfirmedRefusalAnswer>
        </TermsRefusalAnswer>
        {/* The account's theme over the device's (design 185). */}
        <ThemeSync />
        {/* One account per page load, in every tab. */}
        <AccountWatch ask={signedInQuery} />
        {/* How long each screen takes, by route id (design 165). */}
        <VitalsReporter />
        <Devtools />
        <Scripts />
      </body>
    </html>
  );
}
