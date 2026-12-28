import type { JSX, ReactNode } from "react";

import {
  ControlFailureBand,
  FormErrorSummary,
  FormStatus,
  SubmitButton,
} from "../../../ui";
import type { FormShell } from "../../../ui";

/**
 * The Form Contract's frame for the account's small forms: forgot, reset,
 * change password. `kicker` opens the band; a form whose thing is an email says
 * "Not sent".
 */
export function ShellForm({
  form,
  onSubmit,
  submitLabel,
  pendingLabel,
  kicker = "Nothing saved",
  children,
}: Readonly<{
  form: FormShell;
  onSubmit: () => void;
  submitLabel: string;
  pendingLabel: string;
  kicker?: string | undefined;
  children: ReactNode;
}>): JSX.Element {
  return (
    <form
      method="post"
      ref={form.formRef}
      noValidate
      data-part="form"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <FormStatus>{form.status}</FormStatus>
      <FormErrorSummary
        rows={form.summaryRows}
        onFocusField={form.focusField}
        summaryRef={form.summaryRef}
      />
      {children}
      <ControlFailureBand
        failure={form.failure && { kicker, message: form.failure.message }}
        onRetry={form.retry}
        retryRef={form.retryRef}
      />
      <SubmitButton
        label={submitLabel}
        pendingLabel={pendingLabel}
        pending={form.pending}
        tone="ink"
      />
    </form>
  );
}
