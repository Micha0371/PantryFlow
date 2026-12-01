'use strict';
// Per-test limits (ms) for the Node test runners, so a hung async test fails with its name
// instead of stalling the run. Measured 2026-12-01: slowest Node test about 14 s, so
// max(60 s, 4 x 14 s rounded up to 10 s) = 60 s. The integration suite could not be measured
// (needs the local stack), so it keeps the plan's 120 s.
const NODE_TEST_TIMEOUT_MS = 60000;
const INTEGRATION_TEST_TIMEOUT_MS = 120000;

module.exports = { NODE_TEST_TIMEOUT_MS, INTEGRATION_TEST_TIMEOUT_MS };
