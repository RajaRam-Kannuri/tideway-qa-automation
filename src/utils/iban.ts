/**
 * ISO 13616 IBAN check digits (ISO 7064 MOD 97-10): move the country code and check digits to the end, turn letters
 * into numbers (A=10 … Z=35), and the whole number mod 97 must be 1. The independent oracle for test data and for
 * the product's IBAN validation; it knows nothing about Tideway.
 */
const asNumber = (s: string): bigint => BigInt((s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55)));

/** Upper case, spaces removed: the electronic form of an IBAN. */
export const electronicIban = (iban: string): string => iban.replace(/\s+/g, '').toUpperCase();

export function ibanChecksumValid(iban: string): boolean {
  const s = electronicIban(iban);
  return /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s) && asNumber(s) % 97n === 1n;
}

/** The check digits ISO 13616 gives this country code and account (BBAN). */
export function ibanCheckDigits(country: string, bban: string): string {
  return String(98n - (asNumber(`${country}00${bban}`) % 97n)).padStart(2, '0');
}

/** The same IBAN with different, wrong check digits: right country, length and account, so only the checksum is bad. */
export function withWrongCheckDigits(iban: string): string {
  const s = electronicIban(iban);
  const right = Number(s.slice(2, 4));
  const wrong = String(right === 98 ? 2 : right + 1).padStart(2, '0');
  return s.slice(0, 2) + wrong + s.slice(4);
}
