/**
 * Corridors and payout rails Tideway is supposed to support, pinned as reference data. GET /v1/config is asserted
 * against this, so a corridor or rail added or removed in the product shows up as a failing test, never as silently
 * untested scope. Recipient values are synthetic and written for this suite.
 *
 * Adding a payout rail: add a RailTestData row (valid fields, the same fields as a person types them, the masked
 * form, one invalid value per field). Recipient validation, masking and the lifecycle tables pick it up.
 */
import type { PayoutRail } from './product';
import { DAY, HOUR, MIN } from './product';
import { groupInFours } from '../text';

export interface RailTestData {
  key: string; // e.g. "PH/WALLET": how tests refer to it
  /** The corridor as the send page lists it: "Philippines · PHP". */
  label: string;
  corridorId: string;
  country: string;
  currency: string;
  rail: PayoutRail;
  /** A valid set of fields, already normalised. */
  fields: Record<string, string>;
  /** The same destination as a person might type it: spaces, dashes, lower case. Must normalise to `fields`. */
  typed: Record<string, string>;
  /** What the product shows back. */
  masked: string;
  /** One invalid value per field, with why it is invalid. */
  invalid: { field: string; value: string; why: string }[];
  availabilityMs: number;
}

/** The rail the suite uses when a test does not care which: a Philippine bank account. Test data. */
export const DEFAULT_RAIL_KEY = 'PH/BANK';

/** Country names as the send page shows them in its corridor list ("<country> · <currency>"). PH and IN are confirmed by the e2e tests. */
export const COUNTRY_NAMES: Record<string, string> = {
  PH: 'Philippines',
  IN: 'India',
  GB: 'United Kingdom',
  FR: 'France',
  DE: 'Germany',
  IE: 'Ireland',
  IT: 'Italy',
  NL: 'Netherlands',
  ES: 'Spain',
};
/** The send page's label for a corridor: "Philippines · PHP". */
export const corridorLabel = (country: string, currency: string): string => `${COUNTRY_NAMES[country] ?? country} · ${currency}`;

/**
 * Synthetic IBANs, each valid for its own country: right length and format, and ISO 13616 check digits that pass
 * MOD 97-10 (tests/unit/iban.spec.ts proves it). Defined once: some are reused as the invalid value of another corridor.
 */
export const IBANS = {
  FR: 'FR7230006000011234567890A89',
  DE: 'DE44500105175407324931',
  IE: 'IE24TSTB92050112345678',
  IT: 'IT84S0542811101000000654321',
  NL: 'NL18TSTB0123456789',
  ES: 'ES7921000813610123456789',
} as const;

type RailRow = Omit<RailTestData, 'label'>;

/** A euro IBAN rail. Typed as a person writes an IBAN: lower case, in groups of four. */
const iban = (country: keyof typeof IBANS, corridor: string, invalid: string, why: string): RailRow => ({
  key: `${country}/BANK`,
  corridorId: corridor,
  country,
  currency: 'EUR',
  rail: 'BANK',
  fields: { iban: IBANS[country] },
  typed: { iban: groupInFours(IBANS[country].toLowerCase()) },
  masked: `•••• ${IBANS[country].slice(-4)}`,
  invalid: [{ field: 'iban', value: invalid, why }],
  availabilityMs: DAY,
});

const ROWS: RailRow[] = [
  {
    key: 'PH/BANK',
    corridorId: 'DEMO-PH',
    country: 'PH',
    currency: 'PHP',
    rail: 'BANK',
    fields: { bankCode: 'TSTBPHMMXXX', accountNumber: '009876543210' },
    typed: { bankCode: 'tstb phmm xxx', accountNumber: '0098-7654-3210' },
    masked: '•••• 3210',
    availabilityMs: DAY,
    invalid: [
      { field: 'bankCode', value: 'TSTBSGSG', why: 'BIC for another country' },
      { field: 'accountNumber', value: '123456789', why: '9 digits, minimum is 10' },
    ],
  },
  {
    key: 'PH/WALLET',
    corridorId: 'DEMO-PH',
    country: 'PH',
    currency: 'PHP',
    rail: 'WALLET',
    fields: { walletNumber: '+639271234567' },
    typed: { walletNumber: '+63 927 123 4567' },
    masked: '•••• 4567',
    availabilityMs: 30 * MIN,
    invalid: [{ field: 'walletNumber', value: '+638271234567', why: 'mobile numbers start +639' }],
  },
  {
    key: 'PH/CASH_PICKUP',
    corridorId: 'DEMO-PH',
    country: 'PH',
    currency: 'PHP',
    rail: 'CASH_PICKUP',
    fields: { mobileNumber: '+639351234567' },
    typed: { mobileNumber: '+63-935-123-4567' },
    masked: '•••• 4567',
    availabilityMs: 30 * MIN,
    invalid: [{ field: 'mobileNumber', value: '+91981234567', why: 'an Indian number on a Philippine rail' }],
  },
  {
    key: 'IN/BANK',
    corridorId: 'DEMO-IN',
    country: 'IN',
    currency: 'INR',
    rail: 'BANK',
    fields: { ifsc: 'TSTB0A1B2C3', accountNumber: '987654321098' },
    typed: { ifsc: 'tstb0a1b2c3', accountNumber: '9876 5432 1098' },
    masked: '•••• 1098',
    availabilityMs: DAY,
    invalid: [
      { field: 'ifsc', value: 'TSTB1A1B2C3', why: 'fifth character must be 0' },
      { field: 'accountNumber', value: '12345678', why: '8 digits, minimum is 9' },
    ],
  },
  {
    key: 'IN/WALLET',
    corridorId: 'DEMO-IN',
    country: 'IN',
    currency: 'INR',
    rail: 'WALLET',
    fields: { upiId: 'priya.n@testupi' },
    typed: { upiId: 'priya.n@testupi' },
    masked: 'pr•••@testupi',
    availabilityMs: 30 * MIN,
    invalid: [{ field: 'upiId', value: 'priya.n', why: 'no provider handle' }],
  },
  {
    key: 'IN/CASH_PICKUP',
    corridorId: 'DEMO-IN',
    country: 'IN',
    currency: 'INR',
    rail: 'CASH_PICKUP',
    fields: { mobileNumber: '+917012345678' },
    typed: { mobileNumber: '+91 70123 45678' },
    masked: '•••• 5678',
    availabilityMs: 30 * MIN,
    invalid: [{ field: 'mobileNumber', value: '+915012345678', why: 'Indian mobiles start 6-9' }],
  },
  {
    key: 'GB/BANK',
    corridorId: 'DEMO-GB',
    country: 'GB',
    currency: 'GBP',
    rail: 'BANK',
    fields: { sortCode: '200415', accountNumber: '31926819' },
    typed: { sortCode: '20-04-15', accountNumber: '3192 6819' },
    masked: '•••• 6819',
    availabilityMs: 2 * HOUR,
    invalid: [
      { field: 'sortCode', value: '20041', why: '5 digits' },
      { field: 'accountNumber', value: '3192681', why: '7 digits' },
    ],
  },
  iban('FR', 'DEMO-FR', IBANS.DE, 'a German IBAN in the French corridor'),
  iban('DE', 'DEMO-DE', IBANS.DE.slice(0, -1), '21 characters, DE needs 22'),
  iban('IE', 'DEMO-IE', 'IE6412349205011234567', 'bank code must be letters'),
  iban('IT', 'DEMO-IT', 'IT4000542811101000000654321', 'CIN must be a letter'),
  iban('NL', 'DEMO-NL', IBANS.NL.slice(0, -1), '17 characters, NL needs 18'),
  iban('ES', 'DEMO-ES', IBANS.FR, 'a French IBAN in the Spanish corridor'),
];

/** Every supported corridor-rail pair, with the label the send page uses for its corridor. */
export const RAILS: RailTestData[] = ROWS.map(r => ({ ...r, label: corridorLabel(r.country, r.currency) }));

export const rail = (key: string): RailTestData => {
  const r = RAILS.find(x => x.key === key);
  if (!r) throw new Error(`No rail fixture ${key}`);
  return r;
};

/** Corridor-rail pairs that do not exist: the product must refuse them. */
export const UNSUPPORTED_RAILS = [
  { country: 'GB', currency: 'GBP', method: 'WALLET' },
  { country: 'DE', currency: 'EUR', method: 'CASH_PICKUP' },
  { country: 'FR', currency: 'EUR', method: 'WALLET' },
];
export const UNSUPPORTED_CORRIDORS = [
  { country: 'PH', currency: 'INR' },
  { country: 'US', currency: 'USD' },
  { country: 'GB', currency: 'EUR' },
  { country: 'IN', currency: 'PHP' },
];
