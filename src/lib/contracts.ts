/**
 * Shared contracts between lanes, the code form of docs/contracts.md. A
 * contract-shaped change stops and asks first (`.claude/rules/schema.md`).
 *
 * **A barrel, and nothing else.** Everything imports this file, so a mutant
 * that runs at module load here would re-run every test that does. Declare in
 * `./contracts/`; with no mutants, this file can sit in any shard. Contracts
 * not listed below are imported from their own file.
 */
export * from "./contracts/common";
export * from "./contracts/garments";
export * from "./contracts/products";
export * from "./contracts/verdicts";
export * from "./contracts/runs";
export * from "./contracts/weather";
export * from "./contracts/conditions";
export * from "./contracts/backlog";
export * from "./contracts/profile";
export * from "./contracts/audience";
