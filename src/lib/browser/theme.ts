/**
 * The theme on this device. `src/ui/tokens.css` resolves it: no
 * `data-theme` on the root follows the system, and `light` or `dark` pins
 * its ground. This keeps the override in `localStorage`, so the next page's
 * first paint is right.
 *
 * The account's value is the truth for a signed-in runner and replaces this
 * one whenever the root hears it (`ui/ThemeSync`). Where storage is refused
 * the attribute still changes for this page, and the next is the system's.
 */
import type { ThemeChoice } from "../contracts";

/**
The device's key. Changing it costs every device one first paint on the system.
*/
export const THEME_KEY = "dialed.run:theme";

/**
 * A classic inline script for the `<head>`, run before anything paints. Only
 * the two pinned values are applied: anything else in storage means
 * following the system.
 */
export const THEME_HEAD_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

function remember(choice: ThemeChoice): void {
  try {
    if (choice === "system") globalThis.localStorage.removeItem(THEME_KEY);
    else globalThis.localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Refused storage: this page still changes; the next starts on the system.
  }
}

/**
 * Put a choice on the page at once, with no fade, and keep it on the device.
 */
export function applyTheme(
  choice: ThemeChoice,
  root: HTMLElement = document.documentElement,
): void {
  paint(root, choice);
  remember(choice);
}

function paint(root: HTMLElement, choice: ThemeChoice): void {
  if (choice === "system") delete root.dataset.theme;
  else root.dataset.theme = choice;
}

/**
 * Follow a theme another tab put on the device. `storage` fires only in the
 * other tabs, and this never writes back, so nothing can loop. Anything but
 * `light` or `dark` means the system, a cleared storage (`key` null)
 * included. Returns the unsubscribe.
 */
export function followOtherTabs(
  root: HTMLElement = document.documentElement,
): () => void {
  const follow = (event: StorageEvent): void => {
    if (event.key !== THEME_KEY && event.key !== null) return;
    const value = event.newValue;
    paint(root, value === "light" || value === "dark" ? value : "system");
  };
  globalThis.addEventListener("storage", follow);
  return () => {
    globalThis.removeEventListener("storage", follow);
  };
}
