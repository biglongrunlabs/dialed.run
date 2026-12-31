/**
 * Whether this device wants faces blurred. On by default (W3): a privacy
 * default that has to be switched on is one most people never switch on.
 *
 * Only the refusal is stored, since it is what saves the MediaPipe download
 * (`loadModelDetector`).
 *
 * A read that fails means on: failing to read a preference must not silently
 * stop blurring someone's face.
 */

const KEY = "dialed.blurFaces";
const OFF = "off";

export function shouldBlurFaces(storage?: Storage): boolean {
  try {
    const store = storage ?? globalThis.localStorage;
    return store.getItem(KEY) !== OFF;
  } catch {
    // A private window, cleared site data, blocked storage, or no localStorage
    // at all (the Worker, during SSR): no stored refusal, so blur is on.
    return true;
  }
}

/**
 * Records the choice, removing the key when blur is back on so the
 * default is expressed by absence rather than by a second stored value.
 */
export function setBlurPreference(isOn: boolean, storage?: Storage): void {
  try {
    const store = storage ?? globalThis.localStorage;
    if (isOn) {
      store.removeItem(KEY);
      return;
    }
    store.setItem(KEY, OFF);
  } catch {
    // A device that cannot remember the refusal will ask again next
    // time, which is a smaller failure than an exception thrown out of a
    // photo picker.
  }
}
