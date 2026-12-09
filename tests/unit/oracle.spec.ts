import { test, expect } from '@tideway/fixtures';
import { CARD_FEE_EXAMPLE_BPS, CORRIDOR_PRICING, FEE_EDGES, FUNDING_FEE_EXAMPLES, Money, ROUNDING_TIES, expectedQuote } from '@tideway/testkit';

// The pricing oracle is test code that computes expected money. It is checked against literal, hand-worked values
// before anyone trusts it to judge the product. No product needed.

test.describe('the pricing oracle agrees with the hand-worked tables', () => {
  for (const ex of [...CORRIDOR_PRICING, ...ROUNDING_TIES, ...FEE_EDGES]) {
    test(`${Money.ofMinor(ex.send, ex.from).format()} -> ${ex.to}: ${ex.why}`, { tag: ['@money'] }, () => {
      const q = expectedQuote(Money.ofMinor(ex.send, ex.from), ex.to);
      expect({ gets: q.target.toMinorString(), fee: q.totalFee.toMinorString(), pays: q.debit.toMinorString() }).toEqual({
        gets: ex.gets,
        fee: ex.fee,
        pays: ex.pays,
      });
    });
  }

  for (const ex of FUNDING_FEE_EXAMPLES) {
    test(
      `a card funding fee of ${CARD_FEE_EXAMPLE_BPS} bps on ${Money.ofMinor(ex.send, 'USD').format()} is its own half-up line: ${ex.why}`,
      { tag: ['@money'] },
      () => {
        const q = expectedQuote(Money.ofMinor(ex.send, 'USD'), 'PHP', { fundingBps: CARD_FEE_EXAMPLE_BPS });
        expect([q.transferFee, q.fundingFee, q.totalFee, q.debit].map(m => m.toMinorString())).toEqual([ex.transferFee, ex.fundingFee, ex.fee, ex.pays]);
      },
    );
  }
});
