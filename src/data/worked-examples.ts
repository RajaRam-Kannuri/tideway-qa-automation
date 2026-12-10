/**
 * Expected quote amounts worked out by hand from the published rules, and cross-checked once with Python's decimal
 * module during design (not shipped). Literal values: no code computes them, so they cannot share a bug with
 * either the product or this framework's oracle. Amounts are in minor units of each currency.
 *
 * Rules: recipient gets = send x rate, rounded half-even to the receive currency's minor unit.
 *        transfer fee  = 0.50 % of send, rounded half-up, then held between the currency's floor and cap.
 *        total you pay = send + fee.
 */
export interface WorkedExample {
  from: string;
  to: string;
  send: string;
  gets: string;
  fee: string;
  pays: string;
  why: string;
}

export const CORRIDOR_PRICING: WorkedExample[] = [
  // two-decimal to two-decimal: every receive currency a recipient can be paid in
  { from: 'USD', to: 'PHP', send: '10000', gets: '564321', fee: '50', pays: '10050', why: '100.00 x 56.4321 = 5,643.21 exactly; fee 0.50' },
  { from: 'USD', to: 'INR', send: '10000', gets: '834275', fee: '50', pays: '10050', why: '100.00 x 83.4275 = 8,342.75 exactly' },
  { from: 'USD', to: 'GBP', send: '10000', gets: '7895', fee: '50', pays: '10050', why: '100.00 x 0.7895 = 78.95 exactly' },
  { from: 'USD', to: 'EUR', send: '10000', gets: '9228', fee: '50', pays: '10050', why: '100.00 x 0.9228 = 92.28 exactly' },
  // zero-decimal target and source
  {
    from: 'USD',
    to: 'JPY',
    send: '100',
    gets: '150',
    fee: '10',
    pays: '110',
    why: '1.00 x 150.5 = 150.5, a tie, half-even to 150; fee 0.005 below the 0.10 floor',
  },
  { from: 'JPY', to: 'USD', send: '15000', gets: '9967', fee: '75', pays: '15075', why: '15,000 x 0.0066445 = 99.6675 -> 99.67; fee 75 JPY' },
  { from: 'JPY', to: 'USD', send: '1', gets: '1', fee: '15', pays: '16', why: '1 JPY = 0.0066445 USD -> 0.01; fee floor 15 JPY' },
  // three-decimal target and source
  { from: 'USD', to: 'KWD', send: '10000', gets: '30755', fee: '50', pays: '10050', why: '100.00 x 0.30755 = 30.755 KWD exactly' },
  { from: 'USD', to: 'KWD', send: '1', gets: '3', fee: '10', pays: '11', why: '0.01 x 0.30755 = 0.0030755 -> 0.003 KWD' },
  { from: 'KWD', to: 'USD', send: '10000', gets: '3252', fee: '50', pays: '10050', why: '10.000 x 3.2515 = 32.515, a tie, half-even to 32.52' },
  // other send currencies
  { from: 'EUR', to: 'USD', send: '25000', gets: '27092', fee: '125', pays: '25125', why: '250.00 x 1.0837 = 270.925, a tie, half-even to 270.92' },
  {
    from: 'INR',
    to: 'USD',
    send: '100000',
    gets: '1199',
    fee: '800',
    pays: '100800',
    why: '1,000.00 x 0.0119865 = 11.9865 -> 11.99; fee 5.00 raised to the 8.00 floor',
  },
];

/** Exact halves in the conversion: the only inputs that tell half-even from half-up (or from a float). */
export const ROUNDING_TIES: WorkedExample[] = [
  { from: 'USD', to: 'JPY', send: '100', gets: '150', fee: '10', pays: '110', why: '150.5: half-even rounds DOWN to 150 (half-up would give 151)' },
  { from: 'USD', to: 'JPY', send: '300', gets: '452', fee: '10', pays: '310', why: '451.5: half-even rounds UP to 452' },
  { from: 'USD', to: 'JPY', send: '500', gets: '752', fee: '10', pays: '510', why: '752.5: half-even rounds DOWN to 752' },
  { from: 'USD', to: 'JPY', send: '101', gets: '152', fee: '10', pays: '111', why: '152.005 is not a tie: plain rounding to 152' },
  { from: 'KWD', to: 'USD', send: '10000', gets: '3252', fee: '50', pays: '10050', why: '32.515: half-even rounds UP to 32.52' },
  { from: 'EUR', to: 'USD', send: '25000', gets: '27092', fee: '125', pays: '25125', why: '270.925: half-even rounds DOWN to 270.92' },
];

/** Fee floor, cap and the half-up rule at their edges (USD and KWD send, PHP and USD receive). */
export const FEE_EDGES: WorkedExample[] = [
  { from: 'USD', to: 'PHP', send: '1', gets: '56', fee: '10', pays: '11', why: 'smallest amount: fee floor 0.10' },
  { from: 'USD', to: 'PHP', send: '1899', gets: '107165', fee: '10', pays: '1909', why: 'raw fee 0.09495 -> 0.09, raised to the floor' },
  { from: 'USD', to: 'PHP', send: '2000', gets: '112864', fee: '10', pays: '2010', why: 'raw fee exactly the floor' },
  { from: 'USD', to: 'PHP', send: '2099', gets: '118451', fee: '10', pays: '2109', why: 'raw fee 0.10495 rounds down to 0.10' },
  {
    from: 'USD',
    to: 'PHP',
    send: '2100',
    gets: '118507',
    fee: '11',
    pays: '2111',
    why: 'raw fee 0.105, a tie: half-up gives 0.11 (half-even would give 0.10)',
  },
  { from: 'USD', to: 'PHP', send: '99999', gets: '5643154', fee: '500', pays: '100499', why: 'raw fee 4.99995 rounds up to 5.00' },
  { from: 'USD', to: 'PHP', send: '500000', gets: '28216050', fee: '2500', pays: '502500', why: 'raw fee exactly the 25.00 cap' },
  { from: 'USD', to: 'PHP', send: '500100', gets: '28221693', fee: '2500', pays: '502600', why: 'raw fee 25.005 held at the cap' },
  { from: 'USD', to: 'PHP', send: '100000000', gets: '5643210000', fee: '2500', pays: '100002500', why: 'largest allowed send: 1,000,000.00 USD, fee capped' },
  { from: 'KWD', to: 'USD', send: '5999', gets: '1951', fee: '30', pays: '6029', why: 'three-decimal send: raw fee 0.029995 KWD -> 0.030, the floor' },
  { from: 'KWD', to: 'USD', send: '1500000', gets: '487725', fee: '7500', pays: '1507500', why: 'raw fee exactly the 7.500 KWD cap' },
  { from: 'KWD', to: 'USD', send: '1500100', gets: '487758', fee: '7500', pays: '1507600', why: 'raw fee 7.5005 held at the cap' },
  { from: 'JPY', to: 'USD', send: '2999', gets: '1993', fee: '15', pays: '3014', why: 'zero-decimal send: raw fee 14.995 -> 15, the floor' },
  { from: 'JPY', to: 'USD', send: '3100', gets: '2060', fee: '16', pays: '3116', why: 'raw fee 15.5, a tie: half-up gives 16' },
];

/** The card funding fee the examples below and the card-fee tests set on a sandbox account (test data, not a product default). */
export const CARD_FEE_EXAMPLE_BPS = 150;

/** Card funding at CARD_FEE_EXAMPLE_BPS (150 bps): the funding fee is its own line, half-up, with no floor. */
export const FUNDING_FEE_EXAMPLES = [
  { send: '10000', transferFee: '50', fundingFee: '150', fee: '200', pays: '10200', why: '1.50 % of 100.00 = 1.50' },
  { send: '100', transferFee: '10', fundingFee: '2', fee: '12', pays: '112', why: '1.50 % of 1.00 = 0.015, a tie, half-up to 0.02' },
];

/**
 * Published IBAN reference vectors, literal so they cannot share a bug with the checksum oracle (src/utils/iban.ts).
 * Source: the example IBANs printed in the national IBAN registry for each country (SWIFT IBAN Registry).
 */
export const IBAN_REFERENCE_VECTORS = {
  valid: ['GB82WEST12345698765432', 'DE89370400440532013000', 'FR1420041010050500013M02606', 'NL91ABNA0417164300'],
  /** One character changed from a valid vector: a typo the checksum exists to catch. */
  typo: ['GB82WEST12345698765431', 'DE89370400440532013001'],
} as const;
