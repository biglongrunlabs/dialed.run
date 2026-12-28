/**
 * The most the bell's number says before it draws "9+".
 *
 * Its own file because `bellState` reads one row past it and the bell draws by
 * it: the component is in the client bundle, so it cannot import the service
 * that holds the queries.
 */
export const BELL_NUMBER_CAP = 9;
