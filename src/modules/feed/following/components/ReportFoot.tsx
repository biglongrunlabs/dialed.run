import type { ReactNode } from "react";

/**
 * Where Report sits on D and H: at the foot, never in the header, whose slot
 * is for back (round 22). The route hands in the control.
 */
export function ReportFoot({ children }: Readonly<{ children?: ReactNode }>) {
  if (children === undefined) return;
  return (
    <div data-part="report" className="pb-3 text-small text-label">
      {children}
    </div>
  );
}
