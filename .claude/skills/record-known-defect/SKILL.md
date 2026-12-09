---
name: record-known-defect
description: >-
  Record an open Tideway product defect as a known defect, following AGENTS.md "Known defects": choose the next TW id and a severity, wrap the single reproducing assertion in knownDefect(id, symptom, ...), tag the test with '@known-defect' and DEFECTS.tag(id), register it in src/data/known-defects.ts, and add a redacted evidence section plus summary row to docs/defects.md. Use when a correct test fails because the PRODUCT is wrong (never to make a flaky or wrong test pass), or when asked to log/track/document a Tideway bug.
---

# Record a known product defect

Read first: AGENTS.md "Known defects", `src/lib/known-defect.ts` (outcomes), `src/data/known-defects.ts`
(register), `docs/defects.md` (Summary table, severity scale, policy, one evidence section such as TW-130).
Model tests: `tests/api/quotes.spec.ts` (TW-102), `tests/api/recipients.spec.ts` (TW-101),
`tests/e2e/resilience.spec.ts` (TW-152, a UI defect).

## Before you start: is it really the product?
- The test is correct, independent of the product (expected values from `src/utils/expected/` or the contract), and
  fails identically 3 times (`--repeat-each=3`). Not a timing assumption, not test data, not the environment.
- Capture black-box evidence only: the request and the response, via the API or the page. Never read the product's
  source (it is a separate project; that rule has no exception).
- If the expected behaviour is unclear, ask; never weaken the assertion to match what the product does.

## Checklist
1. **Id.** `grep -n "'TW-" src/data/known-defects.ts`. Ids are grouped by area: `TW-00x` known before this work,
   `TW-10x/11x` API, contract and HTTP protocol, `TW-120` auth, `TW-130` documented errors, `TW-15x` browser page.
   Take the next unused number in the matching group (e.g. after `TW-113` comes `TW-114`; after `TW-153`, `TW-154`).
   Never reuse a closed id.
2. **Severity** (register value -> docs/defects.md word, from its severity scale):
   `blocker` = High (money moves without authority, or fraud is made easier);
   `major` = Medium (records, retries or integrations wrong, no money moves wrongly);
   `minor` = Low (documentation or diagnostics).
3. **Register** in `src/data/known-defects.ts`, inside `documented({...})`, in id order within its group:
   `'TW-114': { title: '<what the client observes, one sentence>', severity: 'major' },`
   (`documented()` adds `evidence: docs/defects.md#tw-114` automatically.)
4. **Test.** Title prefixed `TW-114: ` followed by the CORRECT behaviour as a sentence. Tags:
   `['@known-defect', DEFECTS.tag('TW-114'), ...others]`. Import `DEFECTS, knownDefect` from `@tideway/testkit`.
5. **Wrapper.** Setup stays outside. Wrap only the assertion that reproduces the defect, asserting what the product
   SHOULD do, with an assertion message that contains the symptom. The symptom regex matches that message, narrowly.
6. **Evidence** in `docs/defects.md`: a Summary row and a section (templates below), redacted.
7. Update the count sentence under the Summary table ("Nineteen of these run as expected failures ..."), and the
   Guard column of the matching row in `docs/risk-coverage-matrix.md`.

## Template: test (based on tests/api/quotes.spec.ts, TW-102)

```ts
test(
  'TW-114: <the correct behaviour, as a sentence>',
  { tag: ['@known-defect', DEFECTS.tag('TW-114')] },
  async ({ customer }) => {
    const { quote, recipient } = await prepare(customer); // setup: an ordinary failure if it breaks
    const r = await customer.transfers.sendRaw({ quote, recipientId: recipient.id });
    await knownDefect('TW-114', /<words from the message below>/, async () => {
      expect(r.status, '<words from the message>: <what was wrong>').toBe(202);
    });
  },
);
```
UI variant (tests/e2e/resilience.spec.ts): the wrapped assertion is one web-first `await expect(locator, msg)...`.

Outcomes: fails with the symptom -> expected failure (build green); fails otherwise -> real failure ("not with the
documented symptom"); passes -> real failure ("no longer reproduces": confirm, then delete the entry and wrapper).
A new contract violation in the same test also turns it back into a real failure.

## Template: docs/defects.md

Summary row (add in id order with its group):
```md
| [TW-114](#tw-114) | <title> | Medium | Open, found <D Mon> | known defect, [tests/api/<file>.spec.ts:<line of test(>](../tests/api/<file>.spec.ts#L<line>) |
```
Section (before the next defect's `<a id>`; each section ends with `---`):
````md
<a id="tw-114"></a>
## TW-114: <title>

- **Severity:** Medium
- **Status:** Open. Found <D Mon YYYY>.

**Steps to reproduce** (captured <date>). <setup in one sentence; uses the common setup at the top of the log>:

```sh
curl -s -i -X POST $B/v1/<path> "${H[@]}" -d '<body>'
```

**Expected**

<what the contract or the published rules say should happen, citing them>.

**Actual (captured)**

```
HTTP/1.1 <status>
<body, redacted>
```

**Guard.** [tests/api/<file>.spec.ts:<line>](../tests/api/<file>.spec.ts#L<line>). It runs as `knownDefect('TW-114', /<symptom>/, …)` at line <n>.

**Business impact.** <who is hurt and how; a suggested cause only as a labelled inference>.

---
````

## Redaction (rule 5: secrets never reach artifacts)
- Tokens as `tok_‹redacted›`, bearer values as `Bearer ‹redacted›`, webhook secrets as `whsec_‹redacted›`
  (the forms in `src/data/redaction-rules.json`). Never paste `$T`, `WEBHOOK_SECRET` or `.env` values.
- Card numbers: only the sandbox's published test cards, shown as the API masks them (`last4`); CVC and holder
  name removed. Mask account numbers/IBANs as the product does (`•••• 3210`).
- Drop `Date`, `Connection`, `Keep-Alive`, `Transfer-Encoding` headers; use `$B` for the base URL, never a real host.
- After running the test: `npm run artifacts:redact && npm run artifacts:scan` must report nothing.

## Forbidden
- `test.skip`, `test.fixme`, a bare `test.fail()`, or `.only` instead of the wrapper.
- Wrapping setup, several assertions, or the whole test body; a broad symptom such as `/./` or `/expected/`.
- Changing the expected value to the product's wrong answer; deleting the assertion; retries or sleeps.
- Evidence from the product's source, logs or database; unredacted tokens, card data or secrets in docs.

## Verify
```sh
npm run typecheck
npm run lint
npx prettier --check src/data/known-defects.ts tests/<area>/<file>.spec.ts
npx playwright test tests/<area>/<file>.spec.ts --repeat-each=3   # each run: "expected to fail", annotated known-defect: TW-114
npm run artifacts:redact && npm run artifacts:scan
```
Report it as an expected failure, never as passing; do not claim a result you did not run.
