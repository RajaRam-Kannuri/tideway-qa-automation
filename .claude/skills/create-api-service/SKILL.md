---
name: create-api-service
description: Add a Tideway API service object, src/helpers/api/<resource>.service.ts extending ApiService, with x()/xRaw() method pairs, its path in API_PATHS (src/utils/constants/protocol.ts), its types in src/utils/types.ts, and wired into TidewayCustomer/TidewayApi in tideway.api.ts. Use when a test needs to call a Tideway endpoint (from the published contract) that no service covers yet, or a new operation on an existing resource.
---

# Create an API service

Read first: `src/lib/http/api-service.ts` (the x/xRaw convention), `src/helpers/api/quotes.service.ts` and
`src/helpers/api/recipients.service.ts` (models), `src/helpers/api/tideway.api.ts` (wiring),
`src/lib/http/api-response.ts` (`expect(status, purpose)`). Take the endpoint from the published contract
(`CONTRACT_URL`, pinned copy `src/data/openapi.pinned.yaml`), never from the product's source.

## Checklist
1. Path: add the collection path once to `API_PATHS` in `src/utils/constants/protocol.ts` with a `contract:` comment.
   (Older services still write literal paths; new code uses `API_PATHS`.) A new ID prefix goes in `ID_PREFIX`.
2. Types: add the response interface to `src/utils/types.ts`, typed from the contract schema. Amounts are
   minor-unit strings exactly as the API sends them. A request body type lives with its factory
   (`src/data/<thing>.factory.ts`, see `create-factory`) or, if it has no factory, in `types.ts`.
3. Service: one class per resource, `extends ApiService`, a doc comment naming the routes.
4. Every operation is a pair:
   - `xRaw(body: unknown | id)` returns `this.request<T>(...)` untouched (the `ApiResponse`), for tests whose subject
     is the answer. Takes `unknown` bodies so malformed input can be sent.
   - `async x(typed args): Promise<T>` calls `xRaw` and returns `.expect(<status>, '<purpose>')`: a precondition that
     throws an `ApiError` naming the call and correlation ID if it fails.
   - Delete-like calls with nothing to return may be `xRaw` only (as `RecipientsService.deleteRaw`).
5. Auth: customer services get the token through the base constructor; pass `token: null` per call for anonymous
   requests (see `PlatformService.anonymous`).
6. Wire it: customer-owned resource -> `readonly <resource>: <Resource>Service` on `TidewayCustomer`, constructed with
   `new <Resource>Service(http, token)`; unauthenticated surface -> a field on `TidewayApi` (like `platform`).
7. Export the class/types from `src/testkit.ts` only if tests need the type (`export type * from './utils/types'`
   already covers new interfaces).
8. Idempotent POSTs: use `idempotencyHeader` / `newIdempotencyKey` from `src/helpers/api/idempotency.ts`, as
   `TransfersService` does.

## Template (based on src/helpers/api/quotes.service.ts and recipients.service.ts)

`src/utils/constants/protocol.ts`, inside `API_PATHS`:
```ts
  <resources>: '/v1/<resources>', // contract: paths./v1/<resources>
```

`src/utils/types.ts`:
```ts
/** A <resource> as the API returns it. Contract: components.schemas.<Resource>. */
export interface <Resource> {
  id: string;
  status: '<STATE_A>' | '<STATE_B>';
  amount: string; // minor units
  currency: string;
}
```

`src/helpers/api/<resources>.service.ts`:
```ts
import { ApiService } from '../../lib/http/api-service';
import type { <Resource>Request } from '../../data/<resource>.factory'; // as recipients.service.ts imports RecipientRequest
import { API_PATHS } from '../../utils/constants/protocol';
import type { <Resource> } from '../../utils/types';

/** POST/GET /v1/<resources>: <one line on what the resource is to the customer>. */
export class <Resource>sService extends ApiService {
  createRaw(body: unknown) {
    return this.request<<Resource>>('POST', API_PATHS.<resources>, { body });
  }
  async create(body: <Resource>Request): Promise<<Resource>> {
    return (await this.createRaw(body)).expect(201, 'create <resource>');
  }
  getRaw(id: string) {
    return this.request<<Resource>>('GET', `${API_PATHS.<resources>}/${id}`);
  }
  async get(id: string): Promise<<Resource>> {
    return (await this.getRaw(id)).expect(200, `read <resource> ${id}`);
  }
  listRaw() {
    return this.request<{ <resources>: <Resource>[] }>('GET', API_PATHS.<resources>);
  }
  async list(): Promise<<Resource>[]> {
    return (await this.listRaw()).expect(200, 'list <resources>').<resources>;
  }
}
```

`src/helpers/api/tideway.api.ts` (TidewayCustomer):
```ts
import { <Resource>sService } from './<resources>.service';
  readonly <resources>: <Resource>sService;          // field, next to quotes/recipients
  this.<resources> = new <Resource>sService(http, token); // in the constructor, after `const token = ...`
```
Also update the doc comment listing `customer.quotes / conversions / ...`.

Tests then call `customer.<resources>.create(...)` for setup and `customer.<resources>.createRaw(...)` when the
response is under test. Contract validation of every response happens in the fixture automatically.

## Where each piece goes
| Piece | Place |
|---|---|
| Path | `API_PATHS` in `src/utils/constants/protocol.ts` |
| Response type | `src/utils/types.ts` |
| Request body + builder | `src/data/<thing>.factory.ts` |
| Error codes it returns | `ERROR` in `src/utils/constants/errors.ts` |
| Service | `src/helpers/api/<resources>.service.ts` |
| Wiring | `TidewayCustomer` / `TidewayApi` in `src/helpers/api/tideway.api.ts` |
| Multi-call business step | `src/helpers/send-money.helper.ts` / `setup.helper.ts`, not the service |

## Forbidden
- Hard-coded base URL, token or secret (the session holds `SETTINGS.baseURL`; secrets come from settings).
- Reading `process.env` (only `src/lib/settings.ts`), importing product source, or calling non-contract routes
  other than the documented `/v1/test-data/*` sandbox (those belong in `src/helpers/environment/`).
- Importing `components`, `pages`, `fixtures` or `testkit` from `src/helpers` (lint).
- Assertions (`expect` from Playwright) in a service; retries or sleeps; swallowing a failed status in `x()`.
- Generic HTTP plumbing in the service: that goes in `src/lib/http/` and knows nothing of Tideway.

## Verify
```sh
npm run typecheck
npm run lint
npx prettier --check src/helpers/api/<resources>.service.ts src/helpers/api/tideway.api.ts src/utils/types.ts src/utils/constants/protocol.ts
npx playwright test tests/api/<resources>.spec.ts --repeat-each=3
```
A new service ships with at least one API test using both `x()` and `xRaw()` (`create-api-test`).
