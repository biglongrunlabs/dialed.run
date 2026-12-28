/**
 * `ops` has no names of its own on this door: every one lives on a
 * sub-module, and other modules import the narrowest door the name is on
 * (`ops/outbox`, `ops/sentry`, `ops/edge`, `ops/public-web`, `ops/limits`,
 * `ops/gave-up`, …). The Desk's routes use `./functions`, `./client` and
 * the component files.
 */
export {};
