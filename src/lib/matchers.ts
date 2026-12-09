import { expect as baseExpect } from '@playwright/test';
import { ApiResponse } from './http/api-response';
import { Money } from '../utils/money/money';

/**
 * Custom matchers, so failures read in the domain's terms rather than "expected false to be true".
 *
 *   expect(res).toHaveStatus(201)                 shows the method, path, body and correlation ID on failure
 *   expect(fee).toEqualMoney(Money.of('0.50', 'USD'))  compares currency and minor units exactly; prints "0.50 USD"
 */
export const expect = baseExpect.extend({
  toHaveStatus(received: ApiResponse<unknown>, status: number) {
    const pass = received.status === status;
    const where = `${received.call.method} ${received.call.path} [correlation ${received.correlationId}]`;
    return {
      pass,
      name: 'toHaveStatus',
      expected: status,
      actual: received.status,
      message: () =>
        pass
          ? `${where}: expected any status but ${status}`
          : `${where}: expected HTTP ${status}, got ${received.status}\nbody: ${JSON.stringify(received.call.response)}`,
    };
  },

  toEqualMoney(received: Money | undefined, expected: Money) {
    const pass = received instanceof Money && received.equals(expected);
    return {
      pass,
      name: 'toEqualMoney',
      expected: expected.format(),
      actual: received?.format(),
      message: () =>
        pass ? `expected an amount other than ${expected.format()}` : `expected ${expected.format()}, got ${received ? received.format() : '(none)'}`,
    };
  },
});
