/**
 * A ref callback that focuses the element React has just attached: a heading a
 * runner is sent back to, or a field that has just appeared. Pass it only when
 * focus should move (`ref={should ? focusOnMount : undefined}`), since it
 * focuses on every attach.
 */
export function focusOnMount(node: HTMLElement | null): void {
  node?.focus();
}
