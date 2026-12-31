import type { JSX } from "react";

import { ACCOUNT_CLOSED_COPY } from "../../../../lib/contracts/access";
import { APPEAL_ADDRESS } from "../../../../lib/contracts/contact";
import { NoticeBand } from "../../notices/components/NoticeBand";

/**
 * The appeal line around its address, read from the copy rather than
 * written again.
 */
const [BEFORE_ADDRESS, AFTER_ADDRESS] =
  ACCOUNT_CLOSED_COPY.appeal.split(APPEAL_ADDRESS);

/**
 * Operator Screens D4: what a banned runner sees when they try to sign in,
 * by password or Google, as a notice band over the form. Nothing here is the
 * runner's to fix, so its only control is the appeal address.
 *
 * The sign-in page is the only place they can be told: `banUser` deletes
 * their sessions and `ban-gate.ts` refuses every new one. The band shows
 * only after the credentials check out, so it does reveal that the password
 * was right, which the owner accepted.
 *
 * No date and no reason: those reach the runner in the ban email, where an
 * appeal goes too (D-73). The appeal address is for a runner who no longer
 * has that email.
 *
 * **The kicker is heard once** (#1547, D-221): the page's status region says
 * the same words (`CLOSED_SAID` in `auth-page.tsx`) for as long as the band
 * shows, so the drawn kicker is hidden from a reader.
 */
export function AccountClosed(): JSX.Element {
  return (
    <div data-part="account-closed">
      <NoticeBand
        kicker={ACCOUNT_CLOSED_COPY.kicker}
        isKickerHeard
        message={ACCOUNT_CLOSED_COPY.message}
        detail={ACCOUNT_CLOSED_COPY.detail}
        more={
          <>
            {BEFORE_ADDRESS}
            <a
              data-target="inline"
              href={`mailto:${APPEAL_ADDRESS}`}
              className="text-ink underline underline-offset-4"
            >
              {APPEAL_ADDRESS}
            </a>
            {AFTER_ADDRESS}
          </>
        }
      />
    </div>
  );
}
