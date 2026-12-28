import {
  Outlet,
  createFileRoute,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";

import { SignOutButton } from "../../modules/auth/components/SignOutButton";
import { signOut } from "../../modules/auth/client";
import { operatorOrNotFound } from "../../modules/ops/client";
import { DeskSignOutProvider } from "../../modules/ops/desk/components/DeskSignOut";
import { deskAccessQuery, deskTodayQuery } from "../../modules/ops/functions";

/**
 * The Desk (D-35): the door and the data every page under it shares.
 * `beforeLoad` runs before any child's loader, so every page under
 * `/desk` is behind the same not-found for anyone who is not an operator.
 * Each page draws its own shell, naming its rail entry; this layout wires
 * the top bar's Sign out for all of them.
 */
export const Route = createFileRoute("/desk")({
  beforeLoad: async () => {
    operatorOrNotFound(await deskAccessQuery());
  },
  loader: async () => deskTodayQuery(),
  head: () => ({ meta: [{ title: "[desk]" }] }),
  component: DeskLayout,
});

function DeskLayout() {
  const router = useRouter();
  const navigate = useNavigate();
  return (
    <DeskSignOutProvider
      value={
        <SignOutButton
          isDeskBar
          signOut={async () => {
            await signOut();
            // The shell reads "signed in" once, at the root; tell it.
            await router.invalidate();
            await navigate({ to: "/" });
          }}
        />
      }
    >
      <Outlet />
    </DeskSignOutProvider>
  );
}
