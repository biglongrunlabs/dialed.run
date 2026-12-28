import { TanStackDevtools } from "@tanstack/react-devtools";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import type { JSX } from "react";

/**
 * `VITE_DEVTOOLS=off` turns the panel off. Decided here, not in `__root.tsx`:
 * a route file may not branch (`test/architecture/server-functions-are-glue`).
 */
export function areDevtoolsOff(flag: string | undefined): boolean {
  return flag === "off";
}

export function Devtools(): JSX.Element | undefined {
  if (areDevtoolsOff(import.meta.env.VITE_DEVTOOLS)) return undefined;
  return (
    <TanStackDevtools
      config={{ position: "bottom-right" }}
      plugins={[
        {
          name: "Tanstack Router",
          render: <TanStackRouterDevtoolsPanel />,
        },
      ]}
    />
  );
}
