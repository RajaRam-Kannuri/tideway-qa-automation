import { test, expect } from '@tideway/fixtures';
import { IBANS, IBAN_REFERENCE_VECTORS, ibanChecksumValid, withWrongCheckDigits } from '@tideway/testkit';

// The IBAN checksum oracle (ISO 13616, MOD 97-10) is proven against published reference vectors before it judges
// anything; then it guards the suite's own test data, so an invalid "valid" IBAN cannot slip back in. No product needed.

test('the checksum oracle accepts the published reference IBANs and catches a one-character typo', () => {
  expect(IBAN_REFERENCE_VECTORS.valid.map(ibanChecksumValid)).toEqual(IBAN_REFERENCE_VECTORS.valid.map(() => true));
  expect(IBAN_REFERENCE_VECTORS.typo.map(ibanChecksumValid)).toEqual(IBAN_REFERENCE_VECTORS.typo.map(() => false));
});

for (const [country, iban] of Object.entries(IBANS)) {
  test(`test data: the ${country} IBAN has valid check digits, and its wrong-check-digit twin does not`, () => {
    expect([ibanChecksumValid(iban), ibanChecksumValid(withWrongCheckDigits(iban))]).toEqual([true, false]);
  });
}
