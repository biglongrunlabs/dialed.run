import { useEffect, useState } from "react";

/**
 * The zone the runner's device is in, once there is a device to ask. Not the
 * stored home zone, which this does not read yet (#1618).
 *
 * `undefined` (read as UTC) on the first render, as on the server, so
 * hydration compares like with like. A date near midnight therefore moves
 * once after load rather than failing hydration.
 *
 * No dependency list on purpose: every run sets the same string, which React
 * ignores, and there is no array for a mutant to replace.
 */
export function useRunnerZone(): string | undefined {
  const [zone, setZone] = useState<string | undefined>();
  useEffect(() => {
    // run-zone -- a garment's retired day, not a run's: read on the
    // device's clock until it reads the viewer's home zone (#1618)
    setZone(new Intl.DateTimeFormat().resolvedOptions().timeZone);
  });
  return zone;
}
