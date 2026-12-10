# Product defect log

This log covers the defects found in Tideway while building this suite, and three that were known before this work began.

**Black-box evidence only.** Every defect is described by what a client observes through the API or the page: the request sent and the response received. This suite has no access to the product's source, internals or database, so no entry cites product code. Where a cause is suggested, it is an inference from the observed behaviour, labelled as such, for the product team to confirm.

**How the evidence was captured.** Every "Actual" block was captured on 4 Dec 2026 with `curl` against a stable Tideway instance at `http://127.0.0.1:4010` that publishes fixed rates and has no planted defect enabled. Bearer tokens are shown as `tok_‹redacted›`. The headers `Date`, `Connection`, `Keep-Alive` and `Transfer-Encoding` have been removed. On your run, account, quote, recipient and transfer IDs will be different numbers, because the instance numbers them in sequence.

**Common setup for the reproductions.** Create a funded test account, then put its token in `$T`. The same request is used throughout this log. `POST /v1/test-data/accounts` and `POST /v1/test-data/settings` are documented operations of the published contract (`GET /openapi.yaml`), so using them is ordinary black-box use.

```sh
B=http://127.0.0.1:4010
curl -s -X POST $B/v1/test-data/accounts -H 'content-type: application/json' \
  -d '{"balances":[{"currency":"USD","amount":"500000"}]}'
# {"accountId":"acc_20","token":"tok_‹redacted›"}
T=<token from the reply>
H=(-H "authorization: Bearer $T" -H 'content-type: application/json')
curl -s -X POST $B/v1/test-data/settings "${H[@]}" -d '{"payoutMode":"manual"}'
```

## Summary

| ID | Title | Severity | Status | Guard |
|---|---|---|---|---|
| [TW-101](#tw-101) | Payout method `toString`, `constructor` or `__proto__` returns 500, not a validation error | Medium | Open | known defect, [tests/api/recipients.spec.ts:221](../tests/api/recipients.spec.ts#L221) |
| [TW-102](#tw-102) | A BALANCE quote is accepted for a CARD payment when the fees match, and the receipt names the wrong method | Medium | Open | known defect, [tests/api/quotes.spec.ts:414](../tests/api/quotes.spec.ts#L414) |
| [TW-103](#tw-103) | Currencies outside the contract `Currency` enum are published and returned | Medium | Open | known defect, [tests/api/contract.spec.ts:174](../tests/api/contract.spec.ts#L174) |
| [TW-104](#tw-104) | The idempotency fingerprint depends on JSON key order | Medium | Open | known defect, [tests/api/financial-integrity.spec.ts:191](../tests/api/financial-integrity.spec.ts#L191) |
| [TW-105](#tw-105) | The published OpenAPI document contains mangled keys that are not valid in OpenAPI 3.0 | Medium | Open | known defect, [tests/api/contract.spec.ts:164](../tests/api/contract.spec.ts#L164) |
| [TW-106](#tw-106) | Five served routes are missing from the contract | Low | Open | pinned route list (not a known defect), [tests/api/contract.spec.ts:210](../tests/api/contract.spec.ts#L210) |
| [TW-107](#tw-107) | `X-Correlation-ID` is not echoed on `GET /` or `GET /openapi.yaml` | Low | Open | known defect, [tests/api/contract.spec.ts:261](../tests/api/contract.spec.ts#L261) |
| [TW-110](#tw-110) | A currency sent as a JSON array is quoted, and converting the quote books money to a phantom `["PHP"]` balance | High | Open, found 9 Dec | known defect, [tests/api/http-protocol.spec.ts:183](../tests/api/http-protocol.spec.ts#L183) |
| [TW-111](#tw-111) | No request body size limit: a 5 MiB body is parsed and answered 201 | Medium | **Fixed 10 Dec** (found 9 Dec) | regression test, [tests/api/http-protocol.spec.ts:174](../tests/api/http-protocol.spec.ts#L174) |
| [TW-112](#tw-112) | Failed card saves are never throttled, so the API can be used for card testing | High | Open, found 9 Dec | known defect, [tests/api/http-protocol.spec.ts:268](../tests/api/http-protocol.spec.ts#L268) |
| [TW-114](#tw-114) | IBAN check digits are not validated: a mistyped IBAN is accepted in every SEPA corridor | Medium | Open, found 10 Dec | known defect, [tests/api/recipients.spec.ts:83](../tests/api/recipients.spec.ts#L83) |
| [TW-113](#tw-113) | HEAD is not answered like GET | Low | Open, found 9 Dec | known defect, [tests/api/http-protocol.spec.ts:118](../tests/api/http-protocol.spec.ts#L118) |
| [TW-120](#tw-120) | A 401 carries no `WWW-Authenticate` challenge | Low | Open, found 9 Dec | known defect, [tests/api/auth-and-access.spec.ts:201](../tests/api/auth-and-access.spec.ts#L201) |
| [TW-130](#tw-130) | `POST /v1/transfers` answers 422 `amount_mismatch`, a code its contract does not document | Low | Open, found 9 Dec | known defect, [tests/api/documented-errors.spec.ts:155](../tests/api/documented-errors.spec.ts#L155) |
| [TW-150](#tw-150) | After a 5xx on "Confirm and pay" the page retries with a new idempotency key | High | Open, found 9 Dec | known defect, [tests/e2e/resilience.spec.ts:90](../tests/e2e/resilience.spec.ts#L90) |
| [TW-151](#tw-151) | A card saved by an attempt whose answer failed is not offered on retry | Medium | Open, found 9 Dec | known defect, [tests/e2e/resilience.spec.ts:205](../tests/e2e/resilience.spec.ts#L205) |
| [TW-152](#tw-152) | Server errors are shown to the customer as a raw error code | Low | Open, found 9 Dec | known defect, [tests/e2e/resilience.spec.ts:117](../tests/e2e/resilience.spec.ts#L117) |
| [TW-153](#tw-153) | An expired session (401) during payment is not explained | Medium | Open, found 9 Dec | known defect, [tests/e2e/resilience.spec.ts:137](../tests/e2e/resilience.spec.ts#L137) |
| [TW-003](#tw-003) | A card removed during 3-D Secure is still charged | High | Open, known before this work | known defect, [tests/api/cards.spec.ts:334](../tests/api/cards.spec.ts#L334) |
| [TW-004](#tw-004) | Cash pickup references are predictable | High | Open, known before this work | known defect, [tests/api/access-and-input.spec.ts:92](../tests/api/access-and-input.spec.ts#L92) |
| [TW-005](#tw-005) | 403 and 404 reveal whether an account exists | Medium | Open, known before this work | known defect, [tests/api/access-and-input.spec.ts:79](../tests/api/access-and-input.spec.ts#L79) |

Twenty of these run as expected failures: every row except TW-106. TW-106 is guarded differently: the test asserts the exact list of undocumented routes, so it passes today and fails if a route appears or disappears.

**Severity scale.**

| Severity | Meaning |
|---|---|
| High | Money can move without proper authority, or fraud is made easier. |
| Medium | Customer records, retries or integrations behave incorrectly, but no money moves incorrectly. |
| Low | Documentation or diagnostics. |

## Known-defect policy

An open defect is never hidden with `test.skip` or with a bare `test.fail()`. It is wrapped in `knownDefect(id, symptom, correct)` ([src/lib/known-defect.ts](../src/lib/known-defect.ts)):

1. **Setup is outside the wrapper.** Creating the account, quote, recipient or card happens as ordinary code before `knownDefect` is called. A broken setup is therefore an ordinary, red failure. It is never absorbed into the expected failure.
2. **Only the documented symptom counts.** `correct` asserts what the product *should* do. If it fails, and the error message matches the `symptom` regex (for example `/internal_error/` for TW-101), the test is reported as an expected failure, annotated `known-defect: TW-xxx`, and the build stays green.
3. **Any other failure is a real failure.** It reads "failed, but not with the documented symptom … The defect changed or something else broke".
4. **A fix is never silent.** If `correct` passes, the test fails with "TW-xxx no longer reproduces. Confirm the fix, then remove knownDefect() so this becomes a regular regression test." Closing a defect is a deliberate act, and the test becomes a normal regression test.
5. **A new contract break is not absorbed.** If a response in a known-defect test violates the published contract (and the test has not claimed that violation with `contract.waive(...)`), the `http` fixture ([src/fixtures/api.fixture.ts](../src/fixtures/api.fixture.ts)) turns the expected failure back into a real one, and the reporter lists the defect as "changed: new contract violation".

These tests are tagged `@known-defect`. `scripts/planted-defects.mjs` excludes them with `--grep-invert @known-defect`, so an open product defect never counts as a planted defect being caught.

---

<a id="tw-101"></a>
## TW-101: Payout method `toString`, `constructor` or `__proto__` returns 500, not a validation error

- **Severity:** Medium
- **Status:** Open

**Steps to reproduce**

```sh
for m in toString constructor __proto__ CRYPTO; do   # CRYPTO is the control
  curl -s -i -X POST $B/v1/recipients "${H[@]}" \
    -d "{\"name\":\"Asha Rao\",\"country\":\"IN\",\"currency\":\"INR\",\"method\":\"$m\"}"
done
```

**Expected**

The same answer as any other unknown method: `422 {"error":"invalid_method",...}`. The brief for this log said 400. The product's own convention for an unknown method is 422 `invalid_method`, as the `CRYPTO` control below shows, and the guarding test asserts 422.

**Actual (captured)**

```
--- method=toString
HTTP/1.1 500 Internal Server Error
Content-Type: application/json
X-Correlation-ID: d1bab90f-0b4a-422c-b1b4-2f2d07e5b399

{"error":"internal_error"}

--- method=constructor
HTTP/1.1 500 Internal Server Error
X-Correlation-ID: f73da6cf-a9d5-4e31-94e1-f3c90d22bada

{"error":"internal_error"}

--- method=__proto__
HTTP/1.1 500 Internal Server Error
X-Correlation-ID: 33f8e624-fb86-438f-b0e1-d7fb44518e13

{"error":"internal_error"}

--- control: method=CRYPTO
HTTP/1.1 422 Unprocessable Entity
X-Correlation-ID: c8d5c815-aea3-45e2-8a2e-b3e2794c82c6

{"error":"invalid_method","detail":{"supported":["BANK","WALLET","CASH_PICKUP"]}}
```

**Likely cause (inferred from behaviour).** Only names that every JavaScript object inherits (`toString`, `constructor`, `__proto__`) crash; any other unknown name gets the clean 422. That pattern suggests the method is looked up as a key on a plain object, so inherited members are mistaken for a configured rail and a later step fails.

**Guard.** [tests/api/recipients.spec.ts:221](../tests/api/recipients.spec.ts#L221). It runs as `knownDefect('TW-101', /internal_error/, …)` at line 226 and asserts `[422, 'invalid_method']` for all three names.

**Business impact.** No money moves. However:

- A 500 on client input pages on-call staff and distorts error-rate alerts.
- The same unsafe lookup pattern elsewhere could let input reach object internals.

---

<a id="tw-102"></a>
## TW-102: A BALANCE quote is accepted for a CARD payment when the fees match, and the receipt names the wrong method

- **Severity:** Medium
- **Status:** Open

**Steps to reproduce.** This uses the default account settings, where every funding fee is 0 bps.

```sh
curl -s -X POST $B/v1/recipients "${H[@]}" -d '{"name":"Maria Santos","method":"BANK","country":"PH","currency":"PHP","bankCode":"TSTBPHMMXXX","accountNumber":"009876543210"}'
# {"id":"rcp_21",...}
curl -s -X POST $B/v1/payment-methods/cards "${H[@]}" -d '{"number":"4242424242424242","expMonth":12,"expYear":2031,"cvc":"737","holderName":"Test Sender"}'
# {"id":"pm_22","type":"CARD","brand":"VISA","last4":"4242","expMonth":12,"expYear":2031}
curl -s -X POST $B/v1/fx/quotes "${H[@]}" -d '{"from":"USD","to":"PHP","sourceAmount":"10000","fundingMethod":"BALANCE"}'
# {"id":"q_23",...,"feeBreakdown":[{"type":"TRANSFER_FEE","amount":"50","currency":"USD"},{"type":"FUNDING_FEE","fundingMethod":"BALANCE","amount":"0","currency":"USD"}],"fundingMethod":"BALANCE","sourceDebit":"10050",...}
curl -s -i -X POST $B/v1/transfers "${H[@]}" -H 'idempotency-key: tw102-demo' \
  -d '{"quoteId":"q_23","recipientId":"rcp_21","sourceAmount":"10000","paymentMethodId":"pm_22"}'
```

**Expected**

One of two outcomes:

- The payment is refused with `422 requote_required`, because the quote was priced for a different funding method, or
- If the product accepts it, the receipt's `FUNDING_FEE` line names the method actually used (`CARD`).

**Actual (captured)**

```
HTTP/1.1 202 Accepted
Content-Type: application/json
X-Correlation-ID: 699b0780-6f84-4c3e-bbca-683c70de48a4

{"id":"trf_24","status":"SENT_TO_PARTNER",...,"sourceDebit":"10050","sourceCurrency":"USD","fee":{"amount":"50","currency":"USD"},
 "feeBreakdown":[{"type":"TRANSFER_FEE","amount":"50","currency":"USD"},{"type":"FUNDING_FEE","fundingMethod":"BALANCE","amount":"0","currency":"USD"}],
 ...,"timeline":[{"status":"PAYMENT_TAKEN","at":"2026-12-04T04:22:50.017Z","detail":{"from":"CARD","amount":"10050","currency":"USD"}},...],
 "fundingSource":{"type":"CARD","paymentMethodId":"pm_22","brand":"VISA","last4":"4242"},...}
```

The same transfer says `fundingSource.type: "CARD"` and `timeline[0].detail.from: "CARD"`, but `feeBreakdown[].fundingMethod: "BALANCE"`.

**What did not reproduce: "the card fee is not charged".** When the card fee differs from the balance fee, the product refuses correctly. The account below was set to `{"fundingFeeBps":{"CARD":150}}`, given a BALANCE quote, and the quote was paid by card:

```
{"error":"requote_required","detail":"quote was priced for BALANCE"}
```

That correct refusal is a passing regression test: [tests/api/quotes.spec.ts:405](../tests/api/quotes.spec.ts#L405). So no card fee is lost today. The defect is:

- **Mislabelled record.** The receipt names the wrong funding method.
- **Latent risk.** The two observations together (refused when the card fee differs, accepted when the fees are equal) suggest the guard compares fee *rates*, not funding *methods*. If so, any future difference between methods that is not a fee rate (limits, review rules, refund routing shown on the quote) would not be caught.

**Guard.** [tests/api/quotes.spec.ts:414](../tests/api/quotes.spec.ts#L414). It runs as `knownDefect('TW-102', /fee breakdown says/, …)` at line 425 and asserts that the `FUNDING_FEE` line's `fundingMethod` equals `fundingSource.type`.

**Business impact.**

- The customer receipt and the transfer record contradict each other about how the customer paid. That matters for disputes, chargebacks and statements.
- The pricing guard is correct only by coincidence of fee rates.

---

<a id="tw-103"></a>
## TW-103: Currencies outside the contract `Currency` enum are published and returned

- **Severity:** Medium
- **Status:** Open

**Steps to reproduce**

```sh
curl -s -X POST $B/v1/test-data/accounts -H 'content-type: application/json' \
  -d '{"balances":[{"currency":"USD","amount":"500"},{"currency":"BHD","amount":"5000"}]}'
# {"accountId":"acc_30","token":"tok_‹redacted›"}
curl -s -i $B/v1/accounts/acc_30/balances -H "authorization: Bearer $T30"

curl -s -X POST $B/v1/test-data/accounts -H 'content-type: application/json' \
  -d '{"balances":[{"currency":"constructor","amount":"5"}]}'
curl -s $B/v1/accounts/acc_31/balances -H "authorization: Bearer $T31"

curl -s $B/v1/fx/rates   # inspect .currencies
```

**Expected**

- Every currency in a response is one of the contract's `components.schemas.Currency.enum`: `USD, EUR, PHP, INR, JPY, KWD, GBP`, as published at `GET /openapi.yaml`.
- A balance cannot be created in a currency the product does not support.

**Actual (captured)**

```
HTTP/1.1 200 OK
Content-Type: application/json
X-Correlation-ID: 178dbb37-451c-4ce5-addf-45a6f45d7c31

{"balances":[{"currency":"USD","available":"500"},{"currency":"BHD","available":"5000"}]}
```

```
{"accountId":"acc_31","token":"tok_‹redacted›"}
{"balances":[{"currency":"constructor","available":"5"}]}
```

`GET /v1/fx/rates` publishes 14 currencies:

```
['AUD', 'BHD', 'EUR', 'GBP', 'IDR', 'INR', 'JPY', 'KRW', 'KWD', 'OMR', 'PHP', 'SGD', 'USD', 'VND']
```

Seven of them (AUD, BHD, IDR, KRW, OMR, SGD, VND) are not in the enum.

**Note on reach.** The `constructor` balance was created through `POST /v1/test-data/accounts`, a documented test-data operation that should not be exposed in production. The mismatch between the 14 published currencies and the 7-value enum is in the public API.

**Guard.** [tests/api/contract.spec.ts:174](../tests/api/contract.spec.ts#L174). It runs as `knownDefect('TW-103', /outside the contract enum/, …)` at line 184. The test also claims the fixture's contract violation for BHD with `contract.waive(...)` and asserts that the violation was seen, so the defect is owned by this one test and does not cause unrelated failures.

**Business impact.**

- A client generated from the contract with strict enums (Swift, Kotlin, TypeScript unions) fails to decode a balance or rates response the moment one of these currencies appears.
- Accepting arbitrary strings as currency codes also invites the same object-key problems as TW-101.

---

<a id="tw-104"></a>
## TW-104: The idempotency fingerprint depends on JSON key order

- **Severity:** Medium
- **Status:** Open

**Steps to reproduce.** This uses the recipient `rcp_21` from TW-102.

```sh
Q=$(curl -s -X POST $B/v1/fx/quotes "${H[@]}" -d '{"from":"USD","to":"PHP","sourceAmount":"10000"}' | sed 's/^{"id":"\([^"]*\)".*/\1/')
# first request
curl -s -i -X POST $B/v1/transfers "${H[@]}" -H 'idempotency-key: tw104-reordered' -d "{\"quoteId\":\"$Q\",\"recipientId\":\"rcp_21\",\"sourceAmount\":\"10000\"}"
# identical retry
curl -s -i -X POST $B/v1/transfers "${H[@]}" -H 'idempotency-key: tw104-reordered' -d "{\"quoteId\":\"$Q\",\"recipientId\":\"rcp_21\",\"sourceAmount\":\"10000\"}"
# same fields, different order
curl -s -i -X POST $B/v1/transfers "${H[@]}" -H 'idempotency-key: tw104-reordered' -d "{\"sourceAmount\":\"10000\",\"recipientId\":\"rcp_21\",\"quoteId\":\"$Q\"}"
```

**Expected**

The third request has the same key and a semantically identical body, so it replays the original: `202` with `id` `trf_33`.

**Actual (captured)**

```
--- first
HTTP/1.1 202 Accepted
{"id":"trf_33","status":"SENT_TO_PARTNER",...
--- identical retry
HTTP/1.1 202 Accepted
{"id":"trf_33","status":"SENT_TO_PARTNER",...
--- same fields, different order
HTTP/1.1 409 Conflict
Content-Type: application/json
X-Correlation-ID: 3fb9bc68-5cf4-405e-893d-f22f1c153b13

{"error":"idempotency_key_reused","detail":"same key, different request"}
```

The balance afterwards was `{"currency":"USD","available":"489950"}`, which is 5,000.00 − 100.50 once. So the defect fails in the safe direction: there is no double charge. The brief for this log mentioned "409/422". Only 409 was observed.

**Likely cause (inferred from behaviour).** An identical body replays and a reordered body conflicts, so the fingerprint appears to be taken over the raw serialised body rather than over its parsed fields.

**Guard.** [tests/api/financial-integrity.spec.ts:191](../tests/api/financial-integrity.spec.ts#L191). It runs as `knownDefect('TW-104', /idempotency_key_reused/, …)` at line 209. The test sends the two orders with `customer.raw(...)` so the wire order is exact.

**Business impact.**

- A client that retries through a different serialiser (another SDK version, a proxy that re-encodes JSON, a retry queue) gets a false conflict on a payment that actually succeeded.
- The customer is told the request failed. They may then pay again with a new key, which would be a real duplicate payment caused by the error message.

---

<a id="tw-105"></a>
## TW-105: The published OpenAPI document contains mangled keys that are not valid in OpenAPI 3.0

- **Severity:** Medium
- **Status:** Open

**Steps to reproduce**

```sh
curl -s $B/openapi.yaml -o openapi.yaml
grep -n ': null$' openapi.yaml
```

This is the document every client of the API receives, and the one this suite validates against.

**Expected**

Operation Objects carry only the fields that OpenAPI 3.0.3 allows (`summary`, `description`, `responses`, …), plus `x-` extensions. Schema properties and Response Objects likewise. Text that wraps onto a second line stays part of the `summary` or `description`.

**Actual (captured)**

```
278:          then discarded. Never stored or returned.: null
592:      decimals: null
593:      rates and policy: null
677:      newest first: null
717:          or the key was used with a different body: null
875:      USED or EXPIRED: null
992:      fee included: null
```

In context:

```yaml
  /v1/fx/rates:
    get:
      security: []
      summary: Currencies
      decimals: null
      rates and policy: null
...
        holderName:
          type: string
          description: Checked
          then discarded. Never stored or returned.: null
```

The suite's lint ([src/lib/contract/lint.ts](../src/lib/contract/lint.ts)), run against the captured file, reports 6 findings:

```
GET /v1/fx/rates: "decimals"
GET /v1/fx/rates: "rates and policy"
GET /v1/transfers: "newest first"
GET /v1/fx/quotes/{id}: "USED or EXPIRED"
POST /v1/fx/conversions/{id}/reversal: "fee included"
components.schemas.CardInput.holderName: "then discarded. Never stored or returned."
```

The 7th key (line 717, under a `409` Response Object) is also invalid. The lint does not inspect Response Objects, so the test does not count it.

**Guard.** [tests/api/contract.spec.ts:164](../tests/api/contract.spec.ts#L164). It runs as `knownDefect('TW-105', /unknown keys/, …)` at line 166.

**Business impact.**

- Strict OpenAPI tooling (code generators, gateways that import specs, contract-testing services) rejects the document or emits garbage fields.
- The human-readable summaries are truncated. For example, `GET /v1/fx/rates` documents itself as just "Currencies".

---

<a id="tw-106"></a>
## TW-106: Five served routes are missing from the contract

- **Severity:** Low
- **Status:** Open

**Steps to reproduce**

```sh
curl -s $B/openapi.yaml | grep -n '^  /'          # 27 documented paths; none of the five below
curl -s -i $B/health
curl -s -i $B/ -o /dev/null -D -
curl -s -i $B/openapi.yaml -o /dev/null -D -
curl -s -i $B/v1/fx/conversions/conv_59 "${H[@]}"
curl -s -i -X POST $B/v1/test-data/payout-mode "${H[@]}" -d '{}'
curl -s -i $B/v1/accounts "${H[@]}"               # control: a route that is genuinely not served
```

**Expected**

Every route the product serves is in the published contract, or it is not served.

**Actual (captured)**

```
GET /health                     HTTP/1.1 200 OK   {"ok":true}
GET /                           HTTP/1.1 200 OK   Content-Type: text/html; charset=utf-8
GET /openapi.yaml               HTTP/1.1 200 OK   Content-Type: application/yaml; charset=utf-8
GET /v1/fx/conversions/conv_59  HTTP/1.1 200 OK   {"id":"conv_59","status":"COMPLETED","quoteId":"q_58","rate":"150.5","sourceDebit":"110","sourceCurrency":"USD","targetCredit":"150","targetCurrency":"JPY","fee":{"amount":"10","currency":"USD"}}
POST /v1/test-data/payout-mode  HTTP/1.1 200 OK   {"mode":"manual","payoutMode":"manual","fundingMode":"auto","dispatchMode":"instant","reviewMode":"policy","fundingFeeBps":{"BALANCE":0,"CARD":0,"BANK_TRANSFER":0}}
GET /v1/accounts (control)      HTTP/1.1 404 Not Found   {"error":"not_found"}
```

With an unknown ID, `GET /v1/fx/conversions/x_probe` answers `404 {"error":"conversion_not_found"}`. That is a route-specific error, not the generic `not_found`, so the route exists.

`POST /v1/test-data/payout-mode` answers with the same body as the documented `POST /v1/test-data/settings`, so it behaves as an undocumented alias of it. The suite does not call it outside this inventory probe: account settings always go through the documented `/v1/test-data/settings`.

**Guard.** [tests/api/contract.spec.ts:210](../tests/api/contract.spec.ts#L210) (route inventory). This defect is **not** wrapped in `knownDefect`. The test:

1. probes every documented route plus 13 candidate routes,
2. fails if any documented route is not served, and
3. asserts that the served-but-undocumented list equals exactly `['GET /', 'GET /health', 'GET /openapi.yaml', 'GET /v1/fx/conversions/{id}', 'POST /v1/test-data/payout-mode']`.

It passes today. It fails when a route appears or disappears, which is the moment to update this entry. The inventory is attached to the report as `route-inventory.json`.

**Business impact.**

- Undocumented routes are untracked attack surface. `payout-mode` is an undocumented test control that must not reach production.
- Consumers cannot discover `GET /v1/fx/conversions/{id}`, which they would need to show a conversion receipt.

---

<a id="tw-107"></a>
## TW-107: `X-Correlation-ID` is not echoed on `GET /` or `GET /openapi.yaml`

- **Severity:** Low
- **Status:** Open

**Steps to reproduce**

```sh
for p in / /health /openapi.yaml /v1/fx/rates; do
  curl -s -o /dev/null -D - -H 'x-correlation-id: probe-107' $B$p
done
```

**Expected**

Every response carries `X-Correlation-ID: probe-107`.

**Actual (captured)**

```
GET /             HTTP/1.1 200 OK  Content-Type: text/html; charset=utf-8
GET /health       HTTP/1.1 200 OK  Content-Type: application/json  X-Correlation-ID: probe-107
GET /openapi.yaml HTTP/1.1 200 OK  Content-Type: application/yaml; charset=utf-8
GET /v1/fx/rates  HTTP/1.1 200 OK  Content-Type: application/json  X-Correlation-ID: probe-107
```

**Likely cause (inferred from behaviour).** Only the two non-JSON responses (the HTML page and the YAML contract) lack the header, while JSON responses on the same instance echo it. That suggests those two are served on a separate path that bypasses the step adding the correlation ID.

**Guard.** [tests/api/contract.spec.ts:261](../tests/api/contract.spec.ts#L261). It runs as `knownDefect('TW-107', /without a correlation ID/, …)` at line 271.

**Business impact.** A support or SRE investigation cannot join page loads and contract downloads to client logs. This is diagnostics only.

---

<a id="tw-110"></a>
## TW-110: A currency sent as a JSON array is quoted, and converting the quote books money to a phantom `["PHP"]` balance

- **Severity:** High
- **Status:** Open. Found 9 Dec 2026.

**Steps to reproduce** (captured 9 Dec 2026, common setup above)

```sh
curl -s -X POST $B/v1/fx/quotes "${H[@]}" -d '{"from":"USD","to":["PHP"],"sourceAmount":"10000"}'
curl -s -X POST $B/v1/fx/conversions "${H[@]}" -H "idempotency-key: $(uuidgen)" -d '{"quoteId":"<quote id>","sourceAmount":"10000"}'
curl -s $B/v1/accounts/<account id>/balances "${H[@]}"
```

**Expected**

422 on the quote. The contract's `Currency` is a string enum, and the product already answers `unsupported_currency` for unknown currency strings.

**Actual (captured)**

```
{"id":"q_244729","status":"QUOTED","from":"USD","to":["PHP"],"rate":"56.4321",...,"sourceDebit":"10050","targetCredit":"564321",...}
{"id":"conv_244730","status":"COMPLETED","quoteId":"q_244729",...,"sourceDebit":"10050","sourceCurrency":"USD","targetCredit":"564321","targetCurrency":["PHP"],...}
{"balances":[{"currency":"USD","available":"489950"},{"currency":["PHP"],"available":"564321"}]}
```

`GET /v1/ledger/reconciliation` then lists `["PHP"]` as its own currency, next to any real PHP.

**Likely cause (inferred from behaviour).** Currency fields are compared to the supported list without checking the type first, so an array holding a supported code passes, and the array itself is stored.

**Guard.** [tests/api/http-protocol.spec.ts:183](../tests/api/http-protocol.spec.ts#L183). It runs as `knownDefect('TW-110', /array currency was quoted/, …)` at line 192, and asserts only the quote step.

**Business impact.** Real USD leaves the customer's balance and lands in a balance no screen, payout or report treats as PHP. Money moves incorrectly.

---

<a id="tw-111"></a>
## TW-111: No request body size limit

- **Severity:** Medium
- **Status:** Fixed 10 Dec 2026. Found 9 Dec 2026. Tideway now refuses bodies over 1 MB with `413 payload_too_large`, and its contract documents it.

**Steps to reproduce** (captured 9 Dec 2026)

```sh
python3 -c 'print("{\"from\":\"USD\",\"to\":\"PHP\",\"sourceAmount\":\"10000\"}"+" "*5242830)' > big.json   # 5,242,879 bytes
curl -s -o /dev/null -w '%{http_code}\n' -X POST $B/v1/fx/quotes "${H[@]}" --data-binary @big.json
```

**Expected**

413, or at least a refusal before parsing. No valid request is more than a few kilobytes.

**Actual (captured)**

```
201
```

During probing a 50 MiB body was also answered 201. Nothing larger was tried, to protect the shared instance.

**Guard.** [tests/api/http-protocol.spec.ts:174](../tests/api/http-protocol.spec.ts#L174), now a regular regression test: the 5 MiB body must be answered `413 payload_too_large`. Until 10 Dec it ran as `knownDefect('TW-111', /no body size limit/, …)`; the suite reported "TW-111 no longer reproduces" on the first run after the fix, which is how the fix was noticed.

**Business impact.** Any free sandbox account can make the server read and parse arbitrarily large bodies: a memory-exhaustion and denial-of-service risk.

---

<a id="tw-112"></a>
## TW-112: Failed card saves are never throttled, so the API can be used for card testing

- **Severity:** High
- **Status:** Open. Found 9 Dec 2026.

**Steps to reproduce** (captured 9 Dec 2026)

```sh
for i in $(seq 1 20); do
  curl -s -o /dev/null -w '%{http_code} ' -X POST $B/v1/payment-methods/cards "${H[@]}" \
    -d "{\"number\":\"4111111111111111\",\"expMonth\":12,\"expYear\":2031,\"cvc\":\"$((100+i))\",\"holderName\":\"Test Sender\"}"
done
```

**Expected**

After a small number of failures, `429` with a `Retry-After` header.

**Actual (captured)**

```
422 422 422 422 422 422 422 422 422 422 422 422 422 422 422 422 422 422 422 422
HTTP/1.1 422 Unprocessable Entity      (21st attempt: no Retry-After)
{"error":"test_cards_only","detail":"this environment accepts only its published test card numbers"}
```

During probing, 100 consecutive attempts were never limited, and no endpoint ever answered 429.

**Guard.** [tests/api/http-protocol.spec.ts:268](../tests/api/http-protocol.spec.ts#L268). It runs as `knownDefect('TW-112', /none was throttled/, …)` at line 284. Outside the wrapper the test asserts every attempt was refused and no card was saved.

**Business impact.** Card testing: a fraudster can use the endpoint to check stolen card numbers at machine speed. Fraud is made easier.

---

<a id="tw-113"></a>
## TW-113: HEAD is not answered like GET

- **Severity:** Low
- **Status:** Open. Found 9 Dec 2026.

**Steps to reproduce** (captured 9 Dec 2026)

```sh
curl -s -I $B/health
curl -s -I $B/v1/transfers -H "authorization: Bearer $T"
```

**Expected**

The same status as GET: 200 and 200 (RFC 9110 §9.3.2).

**Actual (captured)**

```
HEAD /health        HTTP/1.1 401 Unauthorized     (GET: 200)
HEAD /v1/transfers  HTTP/1.1 404 Not Found        (GET: 200)
```

**Guard.** [tests/api/http-protocol.spec.ts:118](../tests/api/http-protocol.spec.ts#L118). It runs as `knownDefect('TW-113', /HEAD is not answered like GET/, …)` at line 128.

**Business impact.** Uptime monitors and load balancers that probe with HEAD would mark a healthy service as down.

---

<a id="tw-114"></a>

## TW-114: IBAN check digits are not validated

- **Severity:** Medium
- **Status:** Open. Found 10 Dec 2026.

**Steps to reproduce** (captured 10 Dec 2026 against `BASE_URL`, sandbox account from `POST /v1/test-data/accounts`)

```sh
# DE45…: the valid German IBAN DE44500105175407324931 with one check digit changed
curl -s -i -X POST $B/v1/recipients -H "authorization: Bearer $T" -H 'content-type: application/json' \
  -H 'x-correlation-id: evidence-iban-DE45500105175407324931' \
  -d '{"name":"Maria Santos","method":"BANK","currency":"EUR","country":"DE","iban":"DE45500105175407324931"}'
```

**Expected**

`422 invalid_field`, `field: "iban"`. ISO 13616 check digits (MOD 97-10) exist to catch a mistyped IBAN before money is sent; banks and SEPA schemes reject one that fails.

**Actual (captured)**

```
DE45500105175407324931 (check digits wrong)   HTTP/1.1 201 Created   {"id":"rcp_267", …, "corridorId":"DEMO-DE","accountMasked":"•••• 4931"}
DE44500105175407324931 (check digits right)   HTTP/1.1 201 Created   {"id":"rcp_268", …, "corridorId":"DEMO-DE","accountMasked":"•••• 4931"}
```

Both are stored and masked identically, so the customer cannot see the difference. Reproduced in all six SEPA corridors: FR, DE, IE, IT, NL, ES.

**Guard.** [tests/api/recipients.spec.ts:83](../tests/api/recipients.spec.ts#L83), one test per IBAN corridor. It runs as `knownDefect('TW-114', /an IBAN with wrong check digits must be refused/, …)` at line 88. The mistyped IBAN comes from `withWrongCheckDigits()`, and the checksum oracle ([src/utils/iban.ts](../src/utils/iban.ts)) is proven against published reference IBANs in [tests/unit/iban.spec.ts](../tests/unit/iban.spec.ts).

**Business impact.** A one-character typo in an IBAN is accepted. The payout then fails at the receiving bank (a returned payment, fees and a support case), or reaches a different account that happens to exist. Validating the checksum at entry is a cheap, standard control that shifts this failure left to the moment the customer can still fix it.

**Found by.** The suite's own test data: four of its six "valid" IBANs (FR, IE, IT, NL) had wrong check digits and were accepted, which is how the gap showed. They are now corrected and guarded by `tests/unit/iban.spec.ts`.

---

<a id="tw-120"></a>
## TW-120: A 401 carries no `WWW-Authenticate` challenge

- **Severity:** Low
- **Status:** Open. Found 9 Dec 2026.

**Steps to reproduce** (captured 9 Dec 2026)

```sh
curl -s -i $B/v1/transfers
```

**Expected**

`401` with `WWW-Authenticate: Bearer …` (RFC 9110 §15.5.2; RFC 6750 §3). The contract declares the `bearer` security scheme.

**Actual (captured)**

```
HTTP/1.1 401 Unauthorized
Content-Type: application/json
X-Correlation-ID: 0ada8e70-3f82-4eb9-ae6c-08bb387f33ad

{"error":"unauthorized"}
```

**Guard.** [tests/api/auth-and-access.spec.ts:201](../tests/api/auth-and-access.spec.ts#L201). It runs as `knownDefect('TW-120', /WWW-Authenticate/, …)` at line 204.

**Business impact.** Standard HTTP clients and SDKs cannot discover how to authenticate. Integration friction only; access control itself held in every probe.

---

<a id="tw-130"></a>
## TW-130: `POST /v1/transfers` answers 422 `amount_mismatch`, a code its contract does not document

- **Severity:** Low
- **Status:** Open. Found 9 Dec 2026.

**Steps to reproduce** (captured 9 Dec 2026). A PH recipient and a 10000-minor USD→PHP quote, then a transfer naming a different amount:

```sh
curl -s -i -X POST $B/v1/transfers "${H[@]}" -H "idempotency-key: $(uuidgen)" \
  -d '{"quoteId":"<quote id>","recipientId":"<recipient id>","sourceAmount":"9999"}'
```

**Expected**

One of the 422 codes the contract lists for this operation (`quote_expired, insufficient_funds, currency_mismatch, requote_required, invalid_funding_method, invalid_reference, unexpected_field`), or the contract adds `amount_mismatch`.

**Actual (captured)**

```
HTTP/1.1 422 Unprocessable Entity
{"error":"amount_mismatch","detail":"sourceAmount differs from the quote"}
```

No transfer is created (`GET /v1/transfers` → `{"transfers":[]}`). The refusal itself is right; only the contract is incomplete.

**Guard.** [tests/api/documented-errors.spec.ts:155](../tests/api/documented-errors.spec.ts#L155). It runs as `knownDefect('TW-130', /not a documented 422 code/, …)` at line 167.

**Business impact.** A client generated from the contract cannot handle this refusal by code. Documentation only.

---

<a id="tw-150"></a>
## TW-150: After a 5xx on "Confirm and pay" the page retries with a new idempotency key

- **Severity:** High
- **Status:** Open. Found 9 Dec 2026.

**Steps to reproduce** (browser). Reach "Review and pay". Let `POST /v1/transfers` reach the server, but replace its answer with a 503 (the test does this with `page.route`, letting the request through first). Click "Confirm and pay", see the error, click it again.

**Expected**

The retry carries the same `Idempotency-Key`, so the server replays the transfer it already made and the page shows it. This is what the page already does after a network error (see `tests/e2e/send-money.spec.ts:128` and the offline and abort tests in the same file as this guard).

**Actual (captured from the test run on 9 Dec 2026)**

```
Error: after a 5xx the payment may have been applied: the retry must reuse the idempotency key
Expected: "0da2ac7d-ee49-435e-b717-d15b4090dfb5"
Received: "437c350d-28c3-434c-b33d-245eafaac23d"
```

The account has exactly one transfer and was charged once: the test asserts both before the wrapper. While building the test, the page was observed answering the second attempt with "This quote has already been used." (the server's 409 `quote_already_used`). That message is not asserted by the test.

**Likely cause (inferred from behaviour).** The page keeps the key only for network errors and starts a new attempt for any HTTP error.

**Guard.** [tests/e2e/resilience.spec.ts:90](../tests/e2e/resilience.spec.ts#L90). It runs as `knownDefect('TW-150', /must reuse the idempotency key/, …)` at line 111.

**Business impact.** The customer has paid but is told the payment did not go through. The natural next step, getting a new quote and paying again, pays twice. Today only the single-use quote stops the retry itself from paying twice.

---

<a id="tw-151"></a>
## TW-151: A card saved by an attempt whose answer failed is not offered on retry

- **Severity:** Medium
- **Status:** Open. Found 9 Dec 2026.

**Steps to reproduce** (browser). On "Review and pay", add a card; let the save reach the server but replace the answer with a 503. Submit the same card again.

**Expected**

The card the server saved is offered and selected under "Pay with".

**Actual (captured from the test run on 9 Dec 2026)**

```
Error: the card saved by the failed attempt is offered
Locator: getByRole('list', { name: /Pay with/ }).getByRole('button', { name: /Visa •••• 4242/ })
Expected: visible — element(s) not found
```

The API lists exactly one card (asserted before the wrapper). The page says "You have already saved this card." (the server's 409 `card_exists`), but does not show it.

**Guard.** [tests/e2e/resilience.spec.ts:205](../tests/e2e/resilience.spec.ts#L205). It runs as `knownDefect('TW-151', /saved by the failed attempt/, …)` at line 221.

**Business impact.** The customer cannot pay with a card they have just saved without reloading. No money moves incorrectly.

---

<a id="tw-152"></a>
## TW-152: Server errors are shown to the customer as a raw error code

- **Severity:** Low
- **Status:** Open. Found 9 Dec 2026.

**Steps to reproduce** (browser). Answer a transfer, quote or card save with an error the page does not handle specifically, for example 500 `internal_error`.

**Expected**

A message in plain words, with a hint to try again later for 429 and 503.

**Actual (captured from the test run on 9 Dec 2026)**

```
Received string: "Something went wrong (internal_error)."
```

The same pattern was observed for `service_unavailable`, `rate_limited`, `precondition_failed` and `unauthorized`. A stack trace placed in the error body is not shown (asserted by the tests at line 62).

**Guard.** [tests/e2e/resilience.spec.ts:117](../tests/e2e/resilience.spec.ts#L117). It runs as `knownDefect('TW-152', /shows the raw error code/, …)` at line 131.

**Business impact.** Confusing wording; no money or data at risk.

---

<a id="tw-153"></a>
## TW-153: An expired session (401) during payment is not explained

- **Severity:** Medium
- **Status:** Open. Found 9 Dec 2026.

**Steps to reproduce** (browser). Answer "Confirm and pay" with 401 `unauthorized`.

**Expected**

The customer is told the session has expired and how to continue. The test accepts any message mentioning the session or signing in; that wording is this suite's expectation, not product copy.

**Actual (captured from the test run on 9 Dec 2026)**

```
Expected pattern: /session|sign in|log in/i
Received string:  "Something went wrong (unauthorized)."
```

Nothing is paid and the balance is unchanged (asserted before the wrapper).

**Guard.** [tests/e2e/resilience.spec.ts:137](../tests/e2e/resilience.spec.ts#L137). It runs as `knownDefect('TW-153', /told the session expired/, …)` at line 152.

**Business impact.** The customer cannot tell whether to retry, reload or sign in again, and may abandon or repeat the payment.

---

<a id="tw-003"></a>
## TW-003: A card removed during 3-D Secure is still charged

- **Severity:** High
- **Status:** Open. Known before this work.

**Source.** The product team's published list of known, unfixed defects: "A card removed while its payment awaits verification can still be charged." Reproduced independently below.

**Steps to reproduce.** This uses a fresh account (`acc_35`) and the 3-D Secure test card.

```sh
RID=$(curl -s -X POST $B/v1/recipients "${H[@]}" -d '{"name":"Maria Santos","method":"BANK","country":"PH","currency":"PHP","bankCode":"TSTBPHMMXXX","accountNumber":"009876543210"}' | sed 's/.*"id":"\([^"]*\)".*/\1/')
PM=$(curl -s -X POST $B/v1/payment-methods/cards "${H[@]}" -d '{"number":"4000000000003220","expMonth":12,"expYear":2031,"cvc":"737","holderName":"Test Sender"}' | sed 's/.*"id":"\([^"]*\)".*/\1/')
QID=$(curl -s -X POST $B/v1/fx/quotes "${H[@]}" -d '{"from":"USD","to":"PHP","sourceAmount":"10000","fundingMethod":"CARD"}' | sed 's/^{"id":"\([^"]*\)".*/\1/')
curl -s -X POST $B/v1/transfers "${H[@]}" -H 'idempotency-key: tw003' -d "{\"quoteId\":\"$QID\",\"recipientId\":\"$RID\",\"sourceAmount\":\"10000\",\"paymentMethodId\":\"$PM\"}"
curl -s -X DELETE $B/v1/payment-methods/$PM "${H[@]}"
curl -s -i -X POST $B/v1/transfers/trf_39/authenticate "${H[@]}" -d '{"code":"123456"}'
curl -s "$B/v1/ledger/entries?reference=trf_39" "${H[@]}"
curl -s $B/v1/payment-methods "${H[@]}"
```

**Expected**

Once the customer has removed the card, completing the challenge does not capture a payment. The answer is anything other than `200` with a charge.

**Actual (captured, abridged to the relevant fields)**

```
send:          trf_39 AWAITING_AUTHENTICATION {'type': 'three_d_secure', 'attemptsLeft': 3, 'expiresAt': '2026-12-04T04:33:45.749Z'}
delete card:   {"deleted":true}
authenticate:  HTTP/1.1 200 OK
               {"id": "trf_39", "status": "SENT_TO_PARTNER", "sourceDebit": "10050",
                "fundingSource": {"type": "CARD", "paymentMethodId": "pm_37", "brand": "VISA", "last4": "3220"},
                "authentication": {"flow": "CHALLENGE", "result": "AUTHENTICATED"}}
ledger:        card_acquirer DEBIT 10050 USD
               fx_position CREDIT 10000 USD
               fee_revenue CREDIT 50 USD
               fx_position DEBIT 564321 PHP
               payout_clearing CREDIT 564321 PHP
payment methods: {"paymentMethods":[]}
```

**Guard.** [tests/api/cards.spec.ts:334](../tests/api/cards.spec.ts#L334). It runs as `knownDefect('TW-003', /withdrew this card/, …)` at line 340 and asserts that the authenticate status is not 200.

**Business impact.** The customer withdraws consent and is charged anyway (100.50 USD here). This leads to chargebacks and complaints, and a card-scheme or regulatory problem if it happens at scale.

---

<a id="tw-004"></a>
## TW-004: Cash pickup references are predictable

- **Severity:** High
- **Status:** Open. Known before this work.

**Source.** The product team's published list of known, unfixed defects: "Cash pickup references are predictable." Reproduced independently below.

**Steps to reproduce**

```sh
RID=$(curl -s -X POST $B/v1/recipients "${H[@]}" -d '{"name":"Maria Santos","method":"CASH_PICKUP","country":"PH","currency":"PHP","mobileNumber":"+639351234567"}' | sed 's/.*"id":"\([^"]*\)".*/\1/')
for i in 1 2 3 4 5; do
  QID=$(curl -s -X POST $B/v1/fx/quotes "${H[@]}" -d '{"from":"USD","to":"PHP","sourceAmount":"1000"}' | sed 's/^{"id":"\([^"]*\)".*/\1/')
  curl -s -X POST $B/v1/transfers "${H[@]}" -H "idempotency-key: tw004-$i" -d "{\"quoteId\":\"$QID\",\"recipientId\":\"$RID\",\"sourceAmount\":\"1000\"}"
done   # read .pickupReference from each reply
```

**Expected**

References that share no structure an observer could use to guess another customer's reference.

**Actual (captured)**

```
trf_43 PU-100360781
trf_46 PU-100384538
trf_49 PU-100408295
trf_52 PU-100432052
trf_55 PU-100455809
```

Each reference is exactly 23,757 more than the one before. The transfer IDs also step by 3, so the generator appears to add 7,919 per sequence number.

**Guard.** [tests/api/access-and-input.spec.ts:92](../tests/api/access-and-input.spec.ts#L92). It runs as `knownDefect('TW-004', /share a common step/, …)` at line 108.

The test collects 5 references and asserts that the greatest common divisor of their differences is below 1000. That check holds even when parallel tests interleave transfers. Random references would have a common factor of 1 or close to it.

**Business impact.** Anyone who holds one reference can derive others. Where the agent's identity check is weak, that makes it possible to collect someone else's cash.

---

<a id="tw-005"></a>
## TW-005: 403 and 404 reveal whether an account exists

- **Severity:** Medium
- **Status:** Open. Known before this work.

**Source.** The product team's published list of known, unfixed defects: "Balances answer 403 for another account and 404 for a missing one." Reproduced independently below.

**Steps to reproduce**

```sh
curl -s -X POST $B/v1/test-data/accounts -H 'content-type: application/json' -d '{"balances":[{"currency":"USD","amount":"100"}]}'
# {"accountId":"acc_57",...}
curl -s -i $B/v1/accounts/acc_57/balances/USD "${H[@]}"          # exists, not mine
curl -s -i $B/v1/accounts/acc_999999999/balances/USD "${H[@]}"   # does not exist
```

**Expected**

The same status and body for "exists but not yours" and "does not exist". The rest of the API uses 404 for both.

**Actual (captured)**

```
existing other account: HTTP/1.1 403 Forbidden {"error":"forbidden"}
missing account:        HTTP/1.1 404 Not Found {"error":"account_not_found"}
```

**Guard.** [tests/api/access-and-input.spec.ts:79](../tests/api/access-and-input.spec.ts#L79). It runs as `knownDefect('TW-005', /reveals which accounts exist/, …)` at line 86.

The broader cross-account test at line 46 accepts either 403 or 404, but asserts that no balance data is exposed. That part passes.

**Business impact.** An attacker can list valid account IDs. Because IDs are sequential (`acc_20`, `acc_26`, …), the whole customer base can be enumerated as a first step towards targeted fraud.

---

## Observations (not logged as defects)

These were noticed while writing the suite. They are not failures against a stated requirement, so no test fails on them. They are recorded so that a product owner can decide.

1. **The JPY fee cap cannot be reached.**
   - `GET /v1/fx/rates` publishes `feeMax.JPY = 375000` (JPY has 0 decimals) and `maxSourceMajor = 1000000`.
   - At 50 bps, the largest possible JPY fee is 5,000 JPY. The cap would only apply to a send of 75,000,000 JPY or more.
   - Likewise, PHP has a floor and a cap (`500` / `140000` minor), but PHP is not a send currency: `PHP -> USD` is refused as `unsupported_pair` ([quotes.spec.ts:255](../tests/api/quotes.spec.ts#L255)).
   - Either the configuration is wrong, or it is dead configuration that will mislead the next person who reads it.
2. **The contract's quote request omits `fundingMethod`.**
   - The `POST /v1/fx/quotes` request schema in the published `GET /openapi.yaml` lists only `from`, `to` and `sourceAmount`.
   - The product accepts `fundingMethod`, prices on it, and refuses unknown values with `invalid_funding_method` ([quotes.spec.ts:270](../tests/api/quotes.spec.ts#L270)). The `Quote` response schema does document `fundingMethod`.
   - A client built only from the contract cannot ask for a card-priced quote, and so will meet `requote_required` at payment time.
3. **The `Currency` enum is missing currencies the product supports.** The enum lists 7 currencies, and `GET /v1/fx/rates` publishes 14. The enforceable part of this is logged as TW-103. The product owner should decide whether the 7 extra currencies are real (then the enum should grow) or leftovers (then they should be removed from `/v1/fx/rates`).
