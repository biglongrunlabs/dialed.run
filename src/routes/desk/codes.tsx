import { createFileRoute } from "@tanstack/react-router";

import { DeskCodes } from "../../modules/account/access/components/DeskCodes";
import {
  accessDeskQuery,
  createInviteCodeFn,
  restoreInviteCodeFn,
  revokeInviteCodeFn,
} from "../../modules/account/functions";
import {
  DeskPage,
  useDeskToday,
} from "../../modules/ops/desk/components/DeskPage";

/**
 * Desk · Codes. Behind `/desk`'s not-found gate, and every server
 * function checks `requireAdmin` besides.
 */
export const Route = createFileRoute("/desk/codes")({
  loader: async () => accessDeskQuery(),
  component: CodesPage,
});

const ACTIONS = {
  createCode: createInviteCodeFn,
  revoke: revokeInviteCodeFn,
  restore: restoreInviteCodeFn,
};

function CodesPage() {
  const { codes } = Route.useLoaderData();
  const { asOf } = useDeskToday();
  return (
    <DeskPage current="codes">
      <DeskCodes codes={codes} asOf={asOf} actions={ACTIONS} />
    </DeskPage>
  );
}
