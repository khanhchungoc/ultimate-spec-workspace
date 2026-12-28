/**
 * The worker thread of the background scan. The code that finds specs is the UI's, so it is bundled into
 * a file of its own (`scripts/bundle.mjs`) and only loaded here: the host itself does not import it.
 */
import { parentPort, workerData } from 'node:worker_threads';

const scan = require(workerData.entry) as { serveSpecScan(port: typeof parentPort): void };
scan.serveSpecScan(parentPort);
