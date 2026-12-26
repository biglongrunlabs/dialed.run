import type { JSX, ReactNode } from "react";

/**
 * Drawn copy of a sentence the screen's status region is saying: hidden from a
 * screen reader while it does, so it is heard once.
 *
 * **Only while.** A region does not keep its sentence: `useFormSubmit` clears
 * a failure's on the next input, and a borrowed region moves on. Hidden for
 * good, the copy would be on screen and nowhere for a reader. So the caller
 * passes whether the region is saying it now, usually `status === sentence`.
 */
export function Drawn({
  isHeard,
  id,
  className,
  children,
}: Readonly<{
  /**
  Whether the screen's status region is saying this copy now.
  */
  isHeard: boolean;
  /**
   * For a control read with this copy, such as a band's Try again: a
   * description reaches hidden text it points at, so the control keeps it
   * while the copy is hidden (#1639 A12).
   */
  id?: string | undefined;
  className?: string | undefined;
  children: ReactNode;
}>): JSX.Element {
  return (
    <span
      id={id}
      aria-hidden={isHeard ? true : undefined}
      className={className}
    >
      {children}
    </span>
  );
}
