import { test, expect } from '@playwright/test';
import { createRedactor, luhnValid } from '@tideway/lib/redaction/redactor';

// Redaction protects every artifact this framework writes. Rules here are a generic example, not any product's.
const redactor = createRedactor({
  secrets: [
    { name: 'bearer token', pattern: '(Bearer\\s+)[A-Za-z0-9_.-]+', replacement: '$1‹redacted›' },
    { name: 'api key', pattern: 'sk_live_[A-Za-z0-9]{16,}', replacement: 'sk_live_‹redacted›' },
  ],
  cardNumbers: '(?<![\\d])[2-6](?:[ -]?\\d){11,18}(?![\\d])',
  secretKeys: ['cvc', 'authorization', 'password'],
  identifierKeys: ['iban', 'accountNumber'],
});

test('Luhn decides what is a card number', () => {
  expect(luhnValid('4242424242424242')).toBe(true);
  expect(luhnValid('4242424242424241')).toBe(false);
  expect(luhnValid('42424242')).toBe(false); // too short to be a card
});

test('text: tokens and Luhn-valid card numbers are removed; amounts, IDs and non-card digit runs stay', () => {
  const text = 'Authorization: Bearer abc.def-123 card 4242 4242 4242 4242 key sk_live_abcdefghijklmnop amount 100000000000 ref 5555555555554445';
  const out = redactor.text(text);
  expect(out).toBe('Authorization: Bearer ‹redacted› card ‹card …4242› key sk_live_‹redacted› amount 100000000000 ref 5555555555554445');
});

test('values: secret keys are replaced, identifiers keep their last four, nesting and arrays are followed', () => {
  const body = {
    cvc: '737',
    holder: { iban: 'DE44 5001 0517 5407 3249 31', accountNumber: '009876543210' },
    list: [{ Authorization: 'Bearer x' }],
    amount: '10050',
  };
  expect(redactor.value(body)).toEqual({
    cvc: '‹redacted›',
    holder: { iban: '‹…4931›', accountNumber: '‹…3210›' },
    list: [{ Authorization: '‹redacted›' }],
    amount: '10050',
  });
});

test('the scan finds what redaction would remove, and prints only masked samples', () => {
  const findings = redactor.find('Bearer abcdefghijkl and 5555555555554444');
  expect(findings.map(f => f.kind)).toEqual(['bearer token', 'card number']);
  expect(findings.map(f => f.sample).join(' ')).not.toContain('5555555555554444');
  expect(redactor.find(redactor.text('Bearer abcdefghijkl and 5555555555554444'))).toEqual([]);
});
