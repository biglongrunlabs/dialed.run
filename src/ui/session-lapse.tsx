import { useNavigate, useRouter } from "@tanstack/react-router";
import { createContext, useContext } from "react";
import type { JSX, ReactNode } from "react";
import { z } from "zod";

import { writeCarriedEmail } from "../lib/browser/carried-email";
import type { CarriedForm } from "../lib/carried-form";
import { returnPathOf } from "../lib/return-path";
import { EMAIL_MAX_LENGTH, textUpTo } from "../lib/sized";

/**
 * A save refused because the session lapsed, answered (Au7): the runner goes
 * to log-in, carrying the page to return to and the form's noun in the URL.
 * Their address goes in session storage, never the URL
 * (`lib/browser/carried-email`), and is the one the root's loader read while
 * they were signed in, since a lapsed session cannot say whose it was.
 *
 * A context, as `ui/terms-refusal` is, because forms render under tests with
 * no router. With no provider above it, a form shows the lapse as its band.
 *
 * Settles once log-in has opened, so the form's button keeps working until
 * its page has gone (#1254).
 */
export type AnswerSessionLapse = (carried: CarriedForm) => Promise<void>;

const SessionLapse = createContext<AnswerSessionLapse | undefined>(undefined);

/**
 * The root loader's address (`modules/auth`'s `signedInQuery`), parsed
 * rather than read: a match's loader data is `unknown` at this distance,
 * and one that never loaded, or holds no address, carries none.
 */
const addressSchema = textUpTo(EMAIL_MAX_LENGTH).check(z.email());
const rootEmailSchema = z.object({
  loaderData: z.object({ email: addressSchema }),
});

function rootEmail(matches: readonly unknown[]): string | undefined {
  const parsed = rootEmailSchema.safeParse(matches[0]);
  return parsed.success ? parsed.data.loaderData.email : undefined;
}

export function SessionLapseAnswer({
  children,
}: Readonly<{ children: ReactNode }>): JSX.Element {
  const router = useRouter();
  const navigate = useNavigate();
  // Not memoised, as `TermsRefusalAnswer`'s is not: nothing under it keeps
  // the answer's identity.
  const answer: AnswerSessionLapse = async (carried) => {
    writeCarriedEmail(rootEmail(router.state.matches));
    await navigate({
      to: "/auth/login",
      search: { redirect: returnPathOf(router.state.location), carried },
    });
  };
  return (
    <SessionLapse.Provider value={answer}>{children}</SessionLapse.Provider>
  );
}

export function useSessionLapse(): AnswerSessionLapse | undefined {
  return useContext(SessionLapse);
}
