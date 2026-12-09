import { test } from '@playwright/test';

/**
 * A named business step in the report. Boxed, so a failure points at the test line that called the step,
 * not at framework internals. Workflows use it so a report reads as "Send 100.00 USD to Maria Santos > Pay by card".
 */
export function step<T>(title: string, body: () => Promise<T>): Promise<T> {
  return test.step(title, body, { box: true });
}
