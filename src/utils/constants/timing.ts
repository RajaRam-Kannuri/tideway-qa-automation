/**
 * Bounds for waiting on REAL asynchronous behaviour (the sandbox partner answering after its delay, a page noticing
 * a change on its own). Never used to wait for something the test itself controls: those are driven synchronously.
 */

/** Longest wait for an async transfer change, in the API or on the page. Test data: waitForStatus and the e2e tests. */
export const ASYNC_SETTLE_TIMEOUT_MS = 10_000;

/** The same for the standalone single-file build, whose in-page partner runs on the browser's timers. Test data: tests/smoke. */
export const STANDALONE_SETTLE_TIMEOUT_MS = 15_000;

/** Back-off between polls while waiting for a status. Test data: waitForStatus (src/helpers/send-money.helper.ts). */
export const POLL_INTERVALS_MS: number[] = [100, 250, 500];

/** A moment past a deadline: move a clock this far beyond a window to be sure it has closed. Test data. */
export const JUST_PAST_MS = 1_000;
