/**
 * ISO 4217 minor-unit exponents. A product with other currencies registers them; the money type refuses any
 * currency it has no rule for, because guessing the number of decimals is how amounts go wrong by a factor of 100.
 */
const EXPONENTS = new Map<string, number>(
  Object.entries({
    USD: 2,
    EUR: 2,
    GBP: 2,
    CHF: 2,
    CAD: 2,
    AUD: 2,
    NZD: 2,
    SGD: 2,
    HKD: 2,
    SEK: 2,
    NOK: 2,
    DKK: 2,
    PLN: 2,
    CZK: 2,
    PHP: 2,
    INR: 2,
    MXN: 2,
    BRL: 2,
    ZAR: 2,
    AED: 2,
    CNY: 2,
    NGN: 2,
    KES: 2,
    THB: 2,
    IDR: 2,
    MYR: 2,
    PKR: 2,
    TRY: 2,
    JPY: 0,
    KRW: 0,
    VND: 0,
    CLP: 0,
    ISK: 0,
    UGX: 0,
    KWD: 3,
    BHD: 3,
    OMR: 3,
    JOD: 3,
    TND: 3,
    LYD: 3,
  }),
);

export function registerCurrency(code: string, exponent: number): void {
  if (!/^[A-Z]{3}$/.test(code) || !Number.isInteger(exponent) || exponent < 0 || exponent > 4) throw new Error(`Bad currency rule ${code}/${exponent}`);
  EXPONENTS.set(code, exponent);
}

export function exponentOf(currency: string): number {
  const e = EXPONENTS.get(currency);
  if (e === undefined) throw new Error(`No minor-unit rule for currency ${currency}. Register it with registerCurrency().`);
  return e;
}
