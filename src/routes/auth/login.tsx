import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { signInSchema } from "../../lib/contracts";
import {
  AuthPage,
  CREDENTIAL_LABELS,
  CredentialFields,
  LoginCrossLink,
  SessionNotice,
  useAuthForm,
} from "../../modules/auth/components/auth-page";
import {
  AUTH_KICKER,
  goOnSignedIn,
  googleReturn,
  onIfSignedIn,
  parseSignInSearch,
  signIn,
  useCarriedEmail,
} from "../../modules/auth/client";
import { signedInQuery } from "../../modules/auth/functions";
import { useGoogleSignIn } from "../../modules/auth/components/google-button";
import { requiresOnboardingQuery } from "../../modules/onboarding/functions";
import { AccountClosed } from "../../modules/safety/runners/components/AccountClosed";

/**
 * Au2 — and Au7 when a form was carried here by an expired session. The
 * search params are parsed by the module's schema; a bad one is dropped,
 * so an edited URL is still the ordinary log-in page. A runner already
 * signed in goes on (#1386).
 */
export const Route = createFileRoute("/auth/login")({
  validateSearch: parseSignInSearch,
  beforeLoad: (context): Promise<void> =>
    onIfSignedIn(
      {
        signedIn: signedInQuery,
        requiresOnboarding: requiresOnboardingQuery,
      },
      context,
      typeof document !== "undefined",
    ),
  component: LoginPage,
});

function LoginPage() {
  const search = Route.useSearch();
  const [email, setEmail] = useCarriedEmail(search);
  const [password, setPassword] = useState("");

  const google = useGoogleSignIn({
    ...googleReturn("/auth/login", search),
    returnedError: search.error,
    leave: (url) => {
      globalThis.location.assign(url);
    },
  });
  const { form, cause } = useAuthForm({
    schema: signInSchema(),
    action: signIn,
    successMessage: "Logged in.",
    labels: CREDENTIAL_LABELS,
    onSuccess: () => goOnSignedIn(search.redirect, requiresOnboardingQuery),
  });

  return (
    <AuthPage
      heading="Log in"
      kicker={AUTH_KICKER}
      submitLabel="Log in"
      pendingLabel="Logging in"
      form={form}
      cause={cause}
      google={google}
      closed={<AccountClosed />}
      notice={<SessionNotice carried={search.carried} />}
      crossLink={
        <LoginCrossLink carried={search.carried} redirect={search.redirect} />
      }
      onSubmit={() => {
        void form.submit({ email, password });
      }}
    >
      <CredentialFields
        form={form}
        email={email}
        onEmail={setEmail}
        password={password}
        onPassword={setPassword}
        passwordAutoComplete="current-password"
        focusPasswordOnArrival={search.carried !== undefined}
        hasForgotLink
      />
    </AuthPage>
  );
}
