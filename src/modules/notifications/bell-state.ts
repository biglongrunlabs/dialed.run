/**
 * What the bell shows. `verdictsWaiting` is counted only to one past
 * `BELL_NUMBER_CAP`.
 */
export interface BellState {
  unreadCount: number;
  verdictsWaiting: number;
}
