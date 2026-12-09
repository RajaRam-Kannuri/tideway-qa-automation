---
name: create-factory
description: Add a Tideway test-data factory, src/data/<thing>.factory.ts, extending Factory<T, V> from src/lib/factory.ts (valid by default, overrides, variants, `without`), exported through src/testkit.ts. Use when tests need valid request bodies for a resource (a new endpoint, or a body currently built inline in tests) or a new variant of an existing body.
---

# Create a factory

Read first: `src/lib/factory.ts` (the base: `defaults(variant)`, `build(overrides, { variant, without })`,
`buildList`), `src/data/card.factory.ts` and `src/data/recipient.factory.ts` (models),
`tests/unit/framework/factory.spec.ts` (the base's own tests).

## When to use
- A test is about to write a request body by hand (`{ from: ..., to: ..., ... }`) more than once.
- A new service needs a typed body for its `x()` precondition method (see `create-api-service`).
- Extend an existing factory (new variant, helper method like `RecipientFactory.typed`) rather than adding a second
  factory for the same body.

## Checklist
1. File `src/data/<thing>.factory.ts`; class `<Thing>Factory extends Factory<<Thing>Request, <Variant>>`; one
   exported singleton `export const <things> = new <Thing>Factory();`.
2. The request interface lives in the factory file (as `CardRequest`, `RecipientRequest`) and is typed from the
   contract's request schema.
3. `defaults(variant)` returns a body the product ACCEPTS, with a default for `variant` (`= { outcome: 'approved' }`,
   `= rail('PH/BANK')`). Every build returns a fresh object.
4. Product values (cards, rails, IBANs, limits) come from `src/utils/constants/` (`card(...)`, `rail(...)`,
   `VALID_EXPIRY`); synthetic test values (holder names, CVC) are named once in a `<THING>_DEFAULTS` const in the
   factory file with a comment saying they are test data.
5. Variants select a different valid starting point; invalid bodies are made in the test with an override
   (`build({ cvc: '12' })`) or `without: ['field']`, never as a variant.
6. Unique values (references, names that must not collide across workers/repeats) use `uniqueId` from
   `src/lib/ids.ts`, never a literal ID.
7. Export from `src/testkit.ts` next to the others:
   `export { <things>, <Thing>Factory, <THING>_DEFAULTS, type <Thing>Request } from './data/<thing>.factory';`
8. Document usage in the class doc comment as the existing factories do (one line per call shape).

## Template (based on src/data/card.factory.ts)

```ts
import { Factory } from '../lib/factory';
import { DEFAULT_SEND } from './defaults';
import { DEFAULT_RAIL_KEY, rail } from '../utils/constants/corridors';
import type { FundingMethod } from '../utils/constants/product';
import { money } from '../utils/money/money';

/** The parts of a <thing> request that are test data, not product rules. Test data (synthetic). */
export const <THING>_DEFAULTS = { note: 'Test <thing>' } as const;

export interface <Thing>Request {
  from: string;
  to: string;
  sourceAmount: string; // minor units, as the API takes them
  fundingMethod?: FundingMethod;
  note: string;
}
export interface <Thing>Variant {
  to: string;
  fundingMethod?: FundingMethod;
}

/**
 * Valid <thing> request bodies.
 *   <things>.build()                                          the default send, to PHP
 *   <things>.build({}, { variant: { to: 'INR' } })            another valid starting point
 *   <things>.build({ sourceAmount: '0' })                      one invalid field
 *   <things>.build({}, { without: ['to'] })                    a field missing
 */
export class <Thing>Factory extends Factory<<Thing>Request, <Thing>Variant> {
  protected defaults(v: <Thing>Variant = { to: rail(DEFAULT_RAIL_KEY).currency }): <Thing>Request {
    return {
      from: DEFAULT_SEND.currency,
      to: v.to,
      sourceAmount: money(DEFAULT_SEND.amount, DEFAULT_SEND.currency).toMinorString(),
      ...(v.fundingMethod ? { fundingMethod: v.fundingMethod } : {}),
      note: <THING>_DEFAULTS.note,
    };
  }
}

export const <things> = new <Thing>Factory();
```

Every value comes from a named source (`DEFAULT_SEND`, `rail(DEFAULT_RAIL_KEY)`, `money(...).toMinorString()`,
`<THING>_DEFAULTS`), never a literal in the body. Note `src/data/defaults.ts` imports `recipient.factory.ts`; do not
make `defaults.ts` import your new factory back (circular import).

Usage in a test:
```ts
import { <things> } from '@tideway/testkit';
const r = await customer.<resources>.createRaw(<things>.build({}, { without: ['to'] }));
```

## Where each piece goes
| Piece | Place |
|---|---|
| Factory + request interface + test-data defaults | `src/data/<thing>.factory.ts` |
| Product rules it reads (cards, rails, limits) | `src/utils/constants/` |
| Shared default send / journey data | `src/data/defaults.ts` |
| Public export | `src/testkit.ts` |
| Generic builder behaviour (changes to `Factory`) | `src/lib/factory.ts` + `tests/unit/framework/factory.spec.ts` |

## Forbidden
- Importing `helpers`, `components`, `pages`, `fixtures` or `testkit` from `src/data` (lint).
- Calling the product from a factory (factories build bodies; services send them).
- Real card numbers or real personal data: only the sandbox's published test cards (`card()`) and synthetic names.
- Invalid defaults, shared mutable objects returned from `defaults()`, literal resource IDs or idempotency keys.
- Tests importing the factory by path (`src/data/...`): only through `@tideway/testkit`.

## Verify
```sh
npm run typecheck
npm run lint
npx prettier --check src/data/<thing>.factory.ts src/testkit.ts
npx playwright test <spec that uses it> --repeat-each=3
npm run test:unit   # factory base tests; add a case to tests/unit/framework/factory.spec.ts only if src/lib/factory.ts changed
```
