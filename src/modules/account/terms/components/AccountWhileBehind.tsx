import { Link } from "@tanstack/react-router";
import type { JSX, ReactNode } from "react";

import { Icon, Mono } from "../../../../ui";

/**
 * Settings › Account while the runner is behind on the terms (D-95): theirs
 * to read, export and delete, with nothing changeable until they accept. The
 * route uses it twice, for the shell (no tab bar while behind) and for U1's
 * body.
 */
export function AccountUnlessBehindOnTerms({
  isBehind,
  behind,
  children,
}: Readonly<{
  isBehind: boolean;
  /**
  The read-only page, `AccountWhileBehind`, the route's to wire.
  */
  behind: ReactNode;
  children: ReactNode;
}>): ReactNode {
  return isBehind ? behind : children;
}

/**
 * The read-only body of U1:
 *
 * - **Values as text, not fields**, each with a hint and a link back to the
 *   prompt, and no band, because nothing failed.
 * - **API tokens stays open** (D-103): the list shows and Revoke works, and
 *   Create waits for Accept, so its row is a link, not a value.
 * - **Sign out everywhere, Export and Delete stay live** (D-95), so the route
 *   hands in the same three it gives the ordinary page.
 *
 * Strava says only "Connected" or "Not connected": the board names the
 * athlete, which is Strava data this app never stores.
 */
export function AccountWhileBehind({
  account,
  username,
  isStravaConnected,
  signOutEverywhere,
  dataExport,
  deletion,
}: Readonly<{
  account: { email: string; hasPassword: boolean };
  username: string | undefined;
  isStravaConnected: boolean;
  signOutEverywhere: ReactNode;
  dataExport: ReactNode;
  deletion: ReactNode;
}>): JSX.Element {
  return (
    <div data-part="account-while-behind" className="flex flex-col gap-6">
      <ul
        role="list"
        data-part="read-only"
        className="m-0 flex list-none flex-col p-0"
      >
        <ReadOnlyRow label="Email" value={account.email} />
        <ReadOnlyRow
          label="Username"
          value={username === undefined ? "Not picked" : `@${username}`}
        />
        {account.hasPassword ? <ReadOnlyRow label="Password" /> : undefined}
        <ReadOnlyRow
          label="Strava"
          value={isStravaConnected ? "Connected" : "Not connected"}
        />
      </ul>
      <Link
        to="/account/$section"
        params={{ section: "tokens" }}
        data-part="tokens-link"
        className="target flex items-center justify-between gap-3 border-b border-hairline py-3 text-body font-semibold text-ink no-underline"
      >
        API tokens
        {/* Drawn, not said: the link is already the way in. */}
        <Icon name="forward" size={16} className="text-muted" />
      </Link>
      {signOutEverywhere}
      {dataExport}
      {deletion}
    </div>
  );
}

/**
 * One setting, read only: its label, its value as text, and why it
 * cannot be changed yet.
 */
function ReadOnlyRow({
  label,
  value,
}: Readonly<{ label: string; value?: string | undefined }>): JSX.Element {
  return (
    <li
      data-part="read-only-row"
      className="flex flex-col gap-1 border-b border-hairline py-3"
    >
      <Mono step="xs" className="text-muted">
        {label}
      </Mono>
      {value === undefined ? undefined : (
        <span data-part="value" className="text-body text-ink">
          {value}
        </span>
      )}
      <span className="text-small text-muted">
        Accept the Terms to change this.{" "}
        <Link
          data-target="inline"
          to="/account/terms"
          className="font-semibold text-ink underline underline-offset-4"
        >
          Accept
        </Link>
      </span>
    </li>
  );
}
