/**
 * What goes back with a run's settled weather when its move is undone. A
 * sub-module so `runs` can ask for it without widening `weather`'s parent
 * door (design 240 rule 4).
 */
export { settledAgainStatements } from "./undone-move";
