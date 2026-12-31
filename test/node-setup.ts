/**
 * Setup for the `node` project: no test in it reaches a real site (#2438),
 * and one that asks for one fails with the site's name. A server the test
 * starts on this machine still answers.
 */
import { refuseRealSites } from "./platform/refuse-network";

refuseRealSites();
