import fs from 'fs';
import path from 'path';
import { test as base } from '@playwright/test';
import { CallLog } from '../lib/http/call-log';
import { ContractValidator } from '../lib/contract/validator';
import { Evidence } from '../lib/reporting/evidence';
import { expect } from '../lib/matchers';
import { HttpSession } from '../lib/http/http-session';
import { SETTINGS } from '../lib/settings';
import { blurInRecordings } from '../lib/recording-mask';
import { RECORDING_MASK } from '../pages/AppPage';
import { ECHOES_CORRELATION_ID, publishedContract } from '../helpers/contract.helper';
import { REDACT } from '../helpers/redaction';
import { ANNOTATIONS, ATTACHMENTS, TITLE_SEPARATOR } from '../lib/reporting/conventions';
import { CORRELATION_PREFIX, HEADERS } from '../utils/constants/protocol';
import { transferEntity } from '../helpers/evidence';
import { TidewayApi, type TidewayCustomer } from '../helpers/api/tideway.api';
import type { PayoutPartner } from '../helpers/api/payout-partner';

/**
 * What every API test is handed (dependency injection; tests construct nothing themselves):
 *   tideway   the product's entry point: tideway.newCustomer() gives an isolated, funded account
 *   customer  one fresh account (5,000.00 USD; the partner answers only when told), for the common case
 *   partner   the payout partner, sending signed webhooks on its own clock
 *   evidence  scenario, amount checks, transfer timelines and calls; attached when the test fails
 *   contract  the published contract, for the few tests that assert on a contract defect themselves
 *
 * Around every test, with nothing for the test to do:
 *   - every response is validated against the contract the instance publishes; a violation fails the test at
 *     teardown, naming the call and its correlation ID
 *   - every API response must echo the correlation ID it was sent
 *   - on failure, redacted evidence (markdown + JSON) is attached
 *   - any browser page blurs card fields and the developer tools on screen, so a video never shows card data
 */
type TestFixtures = { callLog: CallLog; evidence: Evidence; http: HttpSession; tideway: TidewayApi; customer: TidewayCustomer; partner: PayoutPartner };
type WorkerFixtures = { contract: ContractValidator };

export const test = base.extend<TestFixtures, WorkerFixtures>({
  contract: [
    async ({}, use, workerInfo) => {
      fs.mkdirSync(SETTINGS.observedDir, { recursive: true });
      await use(publishedContract(path.join(SETTINGS.observedDir, `worker-${workerInfo.parallelIndex}-${process.pid}.jsonl`)));
    },
    { scope: 'worker' },
  ],

  // Every browser context, including the smoke tests' standalone page: blurred before the page's first paint.
  context: async ({ context }, use) => {
    await blurInRecordings(context, RECORDING_MASK);
    await use(context);
  },

  callLog: async ({}, use, testInfo) => {
    await use(new CallLog(`${CORRELATION_PREFIX}${testInfo.testId.slice(0, 6)}-${testInfo.repeatEachIndex}`));
  },

  http: async ({ contract, callLog }, use, testInfo) => {
    const http = new HttpSession({ baseURL: SETTINGS.baseURL, log: callLog, redact: REDACT.value, correlationHeader: HEADERS.correlationId });
    if (SETTINGS.contractChecks) {
      http.observe(contract.observer());
      http.observe(({ call, headers }) => {
        const echoed = headers.get(http.correlationHeader);
        if (ECHOES_CORRELATION_ID(call.path) && echoed !== call.correlationId) {
          contract.recordViolation(call, `${http.correlationHeader} not echoed: sent ${call.correlationId}, got ${echoed}`);
        }
      });
    }
    const before = contract.violations.length;
    await use(http);

    const mine = contract.violations.splice(before);
    if (!mine.length) return;
    const text = mine.map(v => `${v.call.method} ${v.call.path} -> ${v.call.status} [${v.call.correlationId}]: ${v.message}`).join('\n');
    await testInfo.attach(ATTACHMENTS.contractViolations, { body: REDACT.text(text), contentType: 'text/plain' });
    if (testInfo.expectedStatus === 'failed') {
      // A known-defect test is expected to fail for ONE documented reason. A new contract break must not be absorbed
      // into that expected failure, so the test counts as a real failure again.
      testInfo.annotations.push({ type: ANNOTATIONS.contractViolation, description: text });
      testInfo.expectedStatus = 'passed';
    }
    expect(
      mine.map(v => v.message),
      `response(s) violate the published contract:\n${text}`,
    ).toEqual([]);
  },

  evidence: async ({ callLog }, use, testInfo) => {
    const ev = new Evidence(callLog, { target: SETTINGS.baseURLIfSet ?? '(no BASE_URL: unit test)', build: SETTINGS.buildLabel, redact: REDACT.value });
    ev.describe(testInfo.titlePath.slice(1).join(TITLE_SEPARATOR));
    await use(ev);
    if (testInfo.status !== 'passed' && testInfo.status !== 'skipped') {
      const error = testInfo.errors.map(e => e.message ?? '').join('\n');
      await testInfo.attach(ATTACHMENTS.evidenceMarkdown, { body: REDACT.text(ev.toMarkdown(testInfo.title, error)), contentType: 'text/markdown' });
      await testInfo.attach(ATTACHMENTS.evidenceJson, { body: JSON.stringify(ev.toJSON(), null, 2), contentType: 'application/json' });
    }
  },

  tideway: async ({ http, evidence }, use) => {
    await use(new TidewayApi(http, t => evidence.track(transferEntity(t))));
  },
  customer: async ({ tideway }, use) => {
    await use(await tideway.newCustomer());
  },
  partner: async ({ tideway }, use) => {
    await use(tideway.partner);
  },
});

export { expect };
