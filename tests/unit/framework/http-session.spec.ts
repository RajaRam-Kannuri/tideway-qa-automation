import http from 'http';
import type { AddressInfo } from 'net';
import { test } from '@playwright/test';
import { expect } from '@tideway/lib/matchers';
import { ApiError } from '@tideway/lib/http/api-response';
import { ApiService } from '@tideway/lib/http/api-service';
import { CallLog } from '@tideway/lib/http/call-log';
import { createRedactor } from '@tideway/lib/redaction/redactor';
import { HttpSession } from '@tideway/lib/http/http-session';
import { perTestKey } from '@tideway/lib/ids';

/** The generic session is told its correlation header; this test product calls it x-request-id. */
const CORRELATION_HEADER = 'x-request-id';

// The HTTP layer against a tiny local server: correlation IDs, redacted call log, observers, setup errors.
let server: http.Server;
let baseURL: string;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      res.setHeader(CORRELATION_HEADER, String(req.headers[CORRELATION_HEADER] ?? ''));
      res.setHeader('content-type', 'application/json');
      if (req.url === '/things' && req.method === 'POST') {
        res.statusCode = 201;
        res.end(JSON.stringify({ id: 'thing_1', echo: JSON.parse(body), auth: req.headers.authorization }));
      } else {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'not_found' }));
      }
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise(r => server.close(r));
});

const redactor = createRedactor({
  secrets: [{ name: 'bearer', pattern: '(Bearer\\s+)\\S+', replacement: '$1‹redacted›' }],
  secretKeys: ['password'],
  identifierKeys: [],
});

class ThingsService extends ApiService {
  createRaw(body: unknown) {
    return this.request<{ id: string }>('POST', '/things', { body });
  }
  async create(name: string) {
    return (await this.createRaw({ name })).expect(201, `create thing ${name}`);
  }
  async missing() {
    return (await this.request('GET', '/nope')).expect(200, 'read the thing');
  }
}

test('every call gets a unique correlation ID, is logged redacted, and is seen by observers', async () => {
  const log = new CallLog('t');
  const seen: string[] = [];
  const session = new HttpSession({
    baseURL,
    log,
    correlationHeader: CORRELATION_HEADER,
    redact: redactor.value,
    observers: [({ call }) => seen.push(`${call.method} ${call.path} ${call.status}`)],
  });
  const things = new ThingsService(session, () => 'secret-token');

  const res = await things.createRaw({ name: 'a', password: 'hunter2' });
  await things.createRaw({ name: 'b' });

  expect(res).toHaveStatus(201);
  expect(res.headers.get(CORRELATION_HEADER)).toBe(res.correlationId);
  expect(log.calls.map(c => c.correlationId)).toEqual(['t-001', 't-002']);
  expect(log.calls[0].request).toEqual({ name: 'a', password: '‹redacted›' });
  expect(JSON.stringify(log.calls)).not.toContain('secret-token');
  expect(JSON.stringify(log.calls)).not.toContain('hunter2');
  expect(seen).toEqual(['POST /things 201', 'POST /things 201']);
});

test('a failed precondition throws ApiError naming the purpose, the call and its correlation ID', async () => {
  const things = new ThingsService(new HttpSession({ baseURL, log: new CallLog('e'), correlationHeader: CORRELATION_HEADER, redact: redactor.value }));
  expect(await things.create('ok')).toMatchObject({ id: 'thing_1' });
  await expect(things.missing()).rejects.toThrow(ApiError);
  await expect(things.missing()).rejects.toThrow(/read the thing: expected HTTP 200 from GET \/nope, got 404 .*\[correlation e-00\d\]/);
});

test('a per-test key is stable within a test and differs between labels', () => {
  expect(perTestKey('first')).toBe(perTestKey('first'));
  expect(perTestKey('first')).not.toBe(perTestKey('second'));
  expect(perTestKey('first')).toMatch(/^idem-first-/);
});
