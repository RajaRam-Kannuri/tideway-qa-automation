import { test, expect } from '@tideway/fixtures';
import {
  DEFECTS,
  ERROR,
  IBANS,
  RAILS,
  RECIPIENT_NAME_MAX_LENGTH,
  UNSUPPORTED_CORRIDORS,
  UNSUPPORTED_RAILS,
  knownDefect,
  money,
  problemOf,
  rail,
  recipients,
  startTransfer,
  withWrongCheckDigits,
} from '@tideway/testkit';

// Risk: money is paid to a destination that cannot receive it, or to the wrong one; recipient data is exposed.
// Coverage choice: every corridor x rail once for acceptance (13 combinations), and one invalid value per DISTINCT
// field rule. Amount x corridor is not multiplied out: pricing depends only on the currency pair, covered in quotes.
// Every table below is driven by RAILS (tideway/domain/reference/corridors.ts): a new payout rail needs no test code.

const TEN_USD = money('10.00', 'USD');

test('the product offers exactly the corridors and rails this suite covers', { tag: ['@smoke'] }, async ({ tideway }) => {
  const cfg = (await tideway.platform.config()).expect(200);
  const offered = cfg.corridors
    .flatMap((c: any) => Object.keys(c.rails).map(m => `${c.receiveCountry}/${m} ${c.id} ${c.receiveCurrency} ${c.rails[m].availability.withinMs}`))
    .sort();
  expect(offered, 'a new corridor or rail needs test data in tideway/domain/reference/corridors.ts before it ships').toEqual(
    RAILS.map(r => `${r.key} ${r.corridorId} ${r.currency} ${r.availabilityMs}`).sort(),
  );
});

test.describe('every corridor and payout rail', () => {
  for (const r of RAILS) {
    test(`${r.key}: valid details are accepted, normalised, masked, and payable`, { tag: ['@recipients'] }, async ({ customer }) => {
      const name = recipients.build({}, { variant: r }).name;
      const typedName = `  ${name.split(' ').join('   ')} `; // as a person might type it: "  Maria   Santos "
      const created = (await customer.recipients.createRaw(recipients.typed(r, { name: typedName }))).expect(
        201,
        'recipient typed with spaces, dashes and lower case',
      );
      expect(created).toEqual({
        id: expect.stringMatching(/^rcp_/),
        name,
        method: r.rail,
        currency: r.currency,
        country: r.country,
        corridorId: r.corridorId,
        accountMasked: r.masked,
      });
      const dup = await customer.recipients.createRaw(recipients.build({}, { variant: r }));
      expect([dup.status, problemOf(dup).error, problemOf(dup).detail], 'the typed and the clean form are the same destination').toEqual([
        409,
        ERROR.recipientExists,
        { id: created.id },
      ]);
      const listed = await customer.recipients.list();
      expect(JSON.stringify(listed), 'full identifiers never come back').not.toContain(Object.values(r.fields).sort((a, b) => b.length - a.length)[0]);
      const q = await customer.quotes.create(TEN_USD, r.currency);
      const t = (await customer.transfers.sendRaw({ quote: q, recipientId: created.id })).expect(202, `pay a ${r.key} recipient`);
      expect([t.payoutMethod, t.targetCurrency, t.recipient.accountMasked, t.expectedAvailability.expectedBy !== undefined]).toEqual([
        r.rail,
        r.currency,
        r.masked,
        true,
      ]);
    });

    for (const bad of r.invalid) {
      test(`${r.key}: ${bad.field} refused when ${bad.why}`, { tag: ['@recipients'] }, async ({ customer }) => {
        const res = await customer.recipients.createRaw(recipients.build({ [bad.field]: bad.value }, { variant: r }));
        expect([res.status, problemOf(res).error, problemOf(res).field]).toEqual([422, ERROR.invalidField, bad.field]);
        expect(await customer.recipients.list(), 'a refused recipient is not stored').toEqual([]);
      });
    }

    if (r.fields.iban) {
      // A one-digit typo in an IBAN is what its ISO 13616 check digits exist to catch before money is sent.

      test(
        `${r.key}: TW-114: an IBAN with wrong check digits is refused`,
        { tag: ['@recipients', '@money', '@known-defect', DEFECTS.tag('TW-114')] },
        async ({ customer }) => {
          const res = await customer.recipients.createRaw(recipients.build({ iban: withWrongCheckDigits(r.fields.iban) }, { variant: r }));
          await knownDefect('TW-114', /an IBAN with wrong check digits must be refused/, async () => {
            expect([res.status, problemOf(res).error, problemOf(res).field], 'an IBAN with wrong check digits must be refused').toEqual([
              422,
              ERROR.invalidField,
              'iban',
            ]);
            expect(await customer.recipients.list(), 'a refused recipient is not stored').toEqual([]);
          });
        },
      );
    }

    test(`${r.key}: every required field is required`, { tag: ['@recipients'] }, async ({ customer }) => {
      for (const field of Object.keys(r.fields)) {
        const res = await customer.recipients.createRaw(recipients.build({}, { variant: r, without: [field] }));
        expect([res.status, problemOf(res).error, problemOf(res).field], `${field} missing`).toEqual([422, ERROR.invalidField, field]);
      }
    });
  }
});

test.describe('recipient rules that apply to every corridor', () => {
  for (const u of UNSUPPORTED_CORRIDORS) {
    test(`${u.country} in ${u.currency} is not a corridor`, async ({ customer }) => {
      const r = await customer.recipients.createRaw(
        recipients.build({ method: 'BANK', ...u, accountNumber: '12345678' }, { variant: rail('PH/BANK'), without: ['bankCode'] }),
      );
      expect([r.status, problemOf(r).error]).toEqual([422, ERROR.unsupportedCorridor]);
    });
  }
  for (const u of UNSUPPORTED_RAILS) {
    test(`${u.country} has no ${u.method} rail`, async ({ customer }) => {
      const r = await customer.recipients.createRaw(
        recipients.build({ ...u, mobileNumber: '+639171234567', walletNumber: '+639171234567' } as any, {
          variant: rail('PH/BANK'),
          without: ['bankCode', 'accountNumber'],
        }),
      );
      expect([r.status, problemOf(r).error]).toEqual([422, ERROR.invalidMethod]);
    });
  }

  // Request-level values that are not a country, a currency or a payout method at all (from the legacy suite).
  const NOT_VALUES: [string, Record<string, unknown>, string][] = [
    ['a country written out instead of its code', { country: 'Philippines' }, ERROR.invalidCountry],
    ['a currency that does not exist', { currency: 'XXX' }, ERROR.unsupportedCurrency],
    ['a payout method the product does not have', { method: 'CHEQUE' }, ERROR.invalidMethod],
  ];
  for (const [why, change, error] of NOT_VALUES) {
    test(`a recipient is refused for ${why}`, async ({ customer }) => {
      const r = await customer.recipients.createRaw(recipients.build(change));
      expect([r.status, problemOf(r).error]).toEqual([422, error]);
      expect(await customer.recipients.list(), 'a refused recipient is not stored').toEqual([]);
    });
  }

  const NAMES: [string, unknown, string][] = [
    ['one letter', 'M', ERROR.invalidName],
    ['digits', 'Maria 2', ERROR.invalidName],
    ['71 characters', 'A'.repeat(RECIPIENT_NAME_MAX_LENGTH + 1), ERROR.invalidName],
    ['missing', undefined, ERROR.invalidName],
    ['markup', '<script>alert(1)</script>', ERROR.invalidName],
  ];
  for (const [why, name, error] of NAMES) {
    test(`a recipient name is refused: ${why}`, async ({ customer }) => {
      const body =
        name === undefined
          ? recipients.build({}, { variant: rail('GB/BANK'), without: ['name'] })
          : recipients.build({ name: name as string }, { variant: rail('GB/BANK') });
      const r = await customer.recipients.createRaw(body);
      expect([r.status, problemOf(r).error]).toEqual([422, error]);
    });
  }

  test('names keep accents, apostrophes and hyphens', async ({ customer }) => {
    const r = (await customer.recipients.createRaw(recipients.build({ name: "Zoë O'Brien-Núñez" }, { variant: rail('GB/BANK') }))).expect(201);
    expect(r.name).toBe("Zoë O'Brien-Núñez");
  });

  test('a field from another rail is refused rather than silently stored', async ({ customer }) => {
    const r = await customer.recipients.createRaw(recipients.build({ iban: IBANS.DE }, { variant: rail('GB/BANK') }));
    expect([r.status, problemOf(r).error, problemOf(r).detail]).toEqual([422, ERROR.unexpectedField, ['iban']]);
  });

  test('a UPI handle is the same destination whatever its letter case', async ({ customer }) => {
    const upi = rail('IN/WALLET');
    (await customer.recipients.createRaw(recipients.build({}, { variant: upi }))).expect(201);
    const r = await customer.recipients.createRaw(recipients.build({ name: 'Priya N', upiId: upi.fields.upiId.toUpperCase() }, { variant: upi }));
    expect([r.status, problemOf(r).error]).toEqual([409, ERROR.recipientExists]);
  });

  test('the same account number on another rail or for another account is not a duplicate', async ({ tideway, customer }) => {
    const wallet = rail('PH/WALLET');
    (await customer.recipients.createRaw(recipients.build({}, { variant: wallet }))).expect(201);
    const cash = await customer.recipients.createRaw(recipients.build({ mobileNumber: wallet.fields.walletNumber }, { variant: rail('PH/CASH_PICKUP') }));
    expect(cash.status).toBe(201);
    const other = await tideway.newCustomer();
    expect((await other.recipients.createRaw(recipients.build({}, { variant: wallet }))).status).toBe(201);
  });

  test(
    'deleting a recipient: gone from the list, cannot be paid, can be added again, and past transfers keep their snapshot',
    { tag: ['@recipients'] },
    async ({ customer }) => {
      const { transfer, recipient } = await startTransfer(customer);
      expect((await customer.recipients.deleteRaw(recipient.id)).expect(200)).toEqual({ deleted: true });
      expect((await customer.recipients.list()).map(r => r.id)).not.toContain(recipient.id);
      const q = await customer.quotes.create(TEN_USD, 'PHP');
      const pay = await customer.transfers.sendRaw({ quote: q, recipientId: recipient.id });
      expect([pay.status, problemOf(pay).error]).toEqual([404, ERROR.recipientNotFound]);
      expect((await customer.recipients.deleteRaw(recipient.id)).status, 'deleting twice').toBe(404);
      expect((await customer.recipients.createRaw(recipients.build({}, { variant: rail('PH/BANK') }))).status, 're-adding after deletion').toBe(201);
      expect((await customer.transfers.get(transfer.id)).recipient).toEqual(transfer.recipient);
    },
  );

  test('a recipient belongs to one account', async ({ tideway, customer }) => {
    const mine = (await customer.recipients.createRaw(recipients.build({}, { variant: rail('PH/BANK') }))).expect(201);
    const other = await tideway.newCustomer();
    const q = await other.quotes.create(TEN_USD, 'PHP');
    expect((await other.transfers.sendRaw({ quote: q, recipientId: mine.id })).status).toBe(404);
    expect((await other.recipients.deleteRaw(mine.id)).status).toBe(404);
    expect(await other.recipients.list()).toEqual([]);
  });

  test('a recipient in one currency cannot receive a quote in another', async ({ customer }) => {
    const gb = (await customer.recipients.createRaw(recipients.build({}, { variant: rail('GB/BANK') }))).expect(201);
    const q = await customer.quotes.create(TEN_USD, 'EUR');
    const r = await customer.transfers.sendRaw({ quote: q, recipientId: gb.id });
    expect([r.status, problemOf(r).error]).toEqual([422, ERROR.currencyMismatch]);
  });
});

test(
  'TW-101: a payout method named like a JavaScript built-in is refused, not a server crash',
  { tag: ['@known-defect', DEFECTS.tag('TW-101')] },
  async ({ customer }) => {
    const india = rail('IN/BANK');
    await knownDefect('TW-101', /internal_error/, async () => {
      for (const method of ['toString', 'constructor', '__proto__']) {
        const r = await customer.recipients.createRaw(recipients.build({ method } as any, { variant: india, without: Object.keys(india.fields) }));
        expect([r.status, problemOf(r).error], `method "${method}"`).toEqual([422, ERROR.invalidMethod]);
      }
    });
  },
);
