# Day 15 Task 1: Brief + agent's output

## 1. The brief I gave the agent

```markdown
# Brief: Characterization tests, then HttpClient + functional interceptors

## Context
- App: `day-15/piece1-HttpClient-Interceptors/quotes-ui` (copy of Day 14 piece 2). Angular 21.2, standalone, zoneless, signals,
  Vitest + jsdom via `ng test`.
- Already there: `auth/auth.service.ts` (token in memory), `auth/auth.interceptor.ts` (Bearer header),
  `auth/login-form/`, `quotes/quotes.service.ts` (getQuotes, getQuote, createQuote), `quotes/quote-list/`,
  `quotes/quote-detail/`, `quotes/quote-form/` (Reactive Forms, NOT rendered but kept and tested),
  `quotes/quote-form-signal/` (Signal Forms, rendered by App).
- Backend: my Week-1 API `day-5/piece6/QuotesApi` on `http://localhost:5115`, proxied as `/api` by the dev
  server.
- Keep it small. No new libraries.

## Work in TWO phases. Stop after Phase 1 and wait for me.

---

## PHASE 1: Characterization tests (no app code changes)

Pin what my real API ACTUALLY returns today, not what you expect. If a response surprises you, the test
records the surprise and you tell me about it. Don't change the expectation to what you think is right.

### Where and how
- File: `quotes-ui/contract/quotes-api.contract.spec.ts`, OUTSIDE `src/`, so `ng test` never needs the API.
- Run with plain Vitest in a Node environment: `quotes-ui/vitest.contract.config.ts`
  (`environment: 'node'`, `include: ['contract/**/*.spec.ts']`) and an npm script
  `"test:contract": "vitest run --config vitest.contract.config.ts"`.
- Use global `fetch` against `http://localhost:5115` directly (no proxy). Base URL overridable by an
  `API_BASE_URL` env var.
- All these endpoints are anonymous; no token needed.

### What I believe the contract is (verify each one)
1. `GET /api/quotes?page=1&size=10` → 200, JSON array. Each item has `id` (number), `author` (string),
   `text` (string), `ownerId` (string), and no other keys. At most 10 items.
2. `GET /api/quotes?page=100000&size=10` → 200 `[]` (the empty state).
3. `GET /api/quotes?page=0&size=10` → 400, `Content-Type` contains `application/problem+json`, body is
   ValidationProblemDetails: `status: 400`, `title: "Invalid pagination parameters."`, a `type` string,
   `errors.page: ["Page must be at least 1."]`, and **`errors.size: []`** (the valid key is still present,
   with an empty array). Pin whether `traceId` is present.
4. `GET /api/quotes?page=1&size=101` → 400, `errors.size: ["Size must be between 1 and 100."]`
   (`Paging:MaxPageSize` = 100).
5. `GET /api/quotes/999999` → 404 with an **empty body** (not ProblemDetails).
6. `GET /api/quotes?size=10` (page missing) → unknown. Find out the status, content type and body, and pin
   them.

### Phase 1 output
- The test file, the config, the script.
- A list of anything that did NOT match my beliefs above.

---

## PHASE 2: HttpClient + functional interceptors (after Phase 1 is green)

### 2.1 Typed error: `src/app/core/api-error.ts`
```ts
export class ApiError extends Error {
  status: number;                          // 0 = network
  title: string;
  fieldErrors: Record<string, string[]>;   // from ValidationProblemDetails.errors, keys as sent
  // message (from Error) = the friendly, user-facing text
}
export function toApiError(err: HttpErrorResponse): ApiError
```
Friendly message rules:
- status 0 → "Can't reach the server. Check your connection and try again."
- body is ProblemDetails with `errors` → the first **non-empty** message (skip `[]` arrays, see item 3).
  If all arrays are empty → `title`.
- ProblemDetails without `errors` → `detail` ?? `title`.
- 404 with empty body → "Not found."
- other 5xx → "Something went wrong on the server. Try again."
- otherwise → `title` ?? `HTTP <status>`.
- Keep `status` so callers can still branch on 401 / 403 / 404.

### 2.2 Interceptors: `src/app/core/http/`
- `retry.interceptor.ts`: retry ONLY idempotent reads (`GET`, `HEAD`) and ONLY temporary failures:
  status `0`, `408`, `429`, `5xx`. Never retry 4xx (400, 401, 403, 404) and never retry POST/PUT/DELETE.
  At most 2 retries; exponential backoff 300 ms, then 600 ms (`retry({ count, delay })` + `timer`).
- `problem-details.interceptor.ts`: `catchError` → `throwError(() => toApiError(err))`. Only map
  `HttpErrorResponse`.
- Keep `auth/auth.interceptor.ts`.
- Order in `app.config.ts`:
  `withInterceptors([authInterceptor, problemDetailsInterceptor, retryInterceptor])`. Explain in a comment
  why retry must be innermost (it needs the raw `HttpErrorResponse.status`, and the mapping must happen
  once, on the final error).

### 2.3 Update every consumer (components now receive `ApiError`, not `HttpErrorResponse`)
- `quote-list`: show `err.message` (e.g. "Size must be between 1 and 100."). Keep loading / empty / error.
- `quote-detail`: still "not found" on `status === 404`; otherwise show `err.message`.
- `quote-form` AND `quote-form-signal`: 401/403 by `status`; 400 field mapping from `err.fieldErrors`
  (keys `Author`/`Text`, case-insensitive; unknown keys → form-level); other errors → form-level message.
- `login-form`: 401 by `status`.
- **Component specs must register the same `problemDetailsInterceptor`**
  (`provideHttpClient(withInterceptors([problemDetailsInterceptor]))`). Otherwise the tests see a raw
  `HttpErrorResponse` while the real app sees an `ApiError`, and the tests stay green while the app breaks.

### 2.4 Unit tests (Vitest, HttpTestingController, fake timers for backoff)
- retry: GET 503 → 503 → 200 succeeds, with the delays respected; GET 400 and GET 404 are NOT retried;
  POST 503 is NOT retried; GET with status 0 retries twice and then fails.
- mapping: the REAL `page=0` body from Phase 1 → `ApiError { status: 400, message: "Page must be at least
  1." }` (proves `[]` is skipped); status 0 → network message; 404 empty body → "Not found."; 500 → server
  message.
- auth header still added.
- All existing tests updated and green.

### Phase 2 output
- New and changed files in full.
- Any assumption not in this brief.
```

## 2. The agent's output

### Phase 1: characterization test (`quotes-ui/contract/quotes-api.contract.spec.ts`)

Run with `npm run test:contract` (plain Vitest, Node environment, `vitest.contract.config.ts`, outside `src/`).

**First run: 5 passed, 1 failed.** Test 6 (page missing) expected 400 and got **500**. The agent did not
"fix" the expectation to match a belief. It found the cause in the API and pinned the real behaviour:
- In Development, minimal APIs throw `BadHttpRequestException` (400) for a missing required `int page`.
- The API's `ExceptionHandlingMiddleware` catches every exception and always answers 500 ProblemDetails.
- So a client mistake is reported as a server error. This is a known API defect, pinned as-is (fixing it
  belongs in the API, out of scope here).

Second run: **6/6 passed.**

```ts
import { describe, expect, it } from 'vitest';

declare const process: { env: Record<string, string | undefined> };
const BASE_URL = process.env['API_BASE_URL'] ?? 'http://localhost:5115';

async function get(path: string) {
  const response = await fetch(`${BASE_URL}${path}`, { headers: { Accept: 'application/json' } });
  return {
    status: response.status,
    contentType: response.headers.get('content-type') ?? '',
    text: await response.text(),
  };
}

describe('Week-1 API contract: GET /api/quotes', () => {
  it('1. page=1&size=10 → 200, array of { id, author, text, ownerId } and nothing else', async () => {
    const res = await get('/api/quotes?page=1&size=10');
    expect(res.status).toBe(200);
    expect(res.contentType).toContain('application/json');
    const quotes = JSON.parse(res.text) as Record<string, unknown>[];
    expect(quotes.length).toBeGreaterThan(0);
    expect(quotes.length).toBeLessThanOrEqual(10);
    for (const quote of quotes) {
      expect(Object.keys(quote).sort()).toEqual(['author', 'id', 'ownerId', 'text']);
      expect(typeof quote['id']).toBe('number');
      expect(typeof quote['author']).toBe('string');
      expect(typeof quote['text']).toBe('string');
      expect(typeof quote['ownerId']).toBe('string');
    }
  });

  it('2. a page past the end → 200 []', async () => {
    const res = await get('/api/quotes?page=100000&size=10');
    expect(res.status).toBe(200);
    expect(JSON.parse(res.text)).toEqual([]);
  });

  it('3. page=0 → 400 ValidationProblemDetails, errors.size is present but EMPTY', async () => {
    const res = await get('/api/quotes?page=0&size=10');
    expect(res.status).toBe(400);
    expect(res.contentType).toContain('application/problem+json');
    const body = JSON.parse(res.text);
    expect(body.status).toBe(400);
    expect(body.title).toBe('Invalid pagination parameters.');
    expect(typeof body.type).toBe('string');
    expect(body.errors).toEqual({ page: ['Page must be at least 1.'], size: [] });
    expect(typeof body.traceId).toBe('string');
  });

  it('4. size=101 → 400, errors.size names the max page size (100)', async () => {
    const res = await get('/api/quotes?page=1&size=101');
    expect(res.status).toBe(400);
    const body = JSON.parse(res.text);
    expect(body.errors).toEqual({ page: [], size: ['Size must be between 1 and 100.'] });
  });

  // SURPRISE found by this test (first run expected 400, got 500): see above.
  it('6. page missing → 500 ProblemDetails from ExceptionHandlingMiddleware (API defect, pinned)', async () => {
    const res = await get('/api/quotes?size=10');
    expect(res.status).toBe(500);
    expect(res.contentType).toContain('application/problem+json');
    expect(JSON.parse(res.text)).toMatchObject({
      status: 500,
      title: 'An unexpected error occurred.',
      detail: 'The server could not complete your request.',
      instance: '/api/quotes',
    });
  });
});

describe('Week-1 API contract: GET /api/quotes/{id}', () => {
  it('5. unknown id → 404 with an EMPTY body (not ProblemDetails)', async () => {
    const res = await get('/api/quotes/999999');
    expect(res.status).toBe(404);
    expect(res.text).toBe('');
  });
});
```

### Phase 2: typed error (`src/app/core/api-error.ts`, first version)

```ts
export const NETWORK_MESSAGE = "Can't reach the server. Check your connection and try again.";
export const SERVER_MESSAGE = 'Something went wrong on the server. Try again.';
export const NOT_FOUND_MESSAGE = 'Not found.';

export class ApiError extends Error {
  constructor(
    readonly status: number,                         // 0 = network error (no response)
    readonly title: string,
    readonly fieldErrors: Record<string, string[]>,  // ValidationProblemDetails.errors
    message: string,                                  // friendly, user-facing text
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ProblemDetails { type?: string; title?: string; status?: number; detail?: string; errors?: Record<string, string[]>; }

function asProblemDetails(body: unknown): ProblemDetails | null {
  if (body !== null && typeof body === 'object' && ('title' in body || 'errors' in body)) return body as ProblemDetails;
  return null;
}

// My API sends EVERY pagination key, even the valid one, with an empty array (contract test 3).
function firstFieldMessage(errors: Record<string, string[]>): string | undefined {
  return Object.values(errors).find(messages => messages.length > 0)?.[0];
}

export function toApiError(err: HttpErrorResponse): ApiError {
  const status = err.status;
  if (status === 0) return new ApiError(0, 'Network error', {}, NETWORK_MESSAGE);

  const problem = asProblemDetails(err.error);
  const title = problem?.title ?? `HTTP ${status}`;
  const fieldErrors = problem?.errors ?? {};

  let message: string;
  if (problem?.errors) message = firstFieldMessage(problem.errors) ?? title;
  else if (problem) message = problem.detail ?? title;
  else if (status === 404) message = NOT_FOUND_MESSAGE;   // my API's 404 has an empty body
  else if (status >= 500) message = SERVER_MESSAGE;       // ← the bug (see agent-fix-output.md)
  else message = title;

  return new ApiError(status, title, fieldErrors, message);
}
```

### Phase 2: interceptors

`src/app/core/http/retry.interceptor.ts`
```ts
const RETRYABLE_METHODS = ['GET', 'HEAD'];        // POST could create a duplicate quote
export const RETRY_DELAYS_MS = [300, 600];        // exponential backoff

export function isTemporaryFailure(err: unknown): boolean {
  return err instanceof HttpErrorResponse &&
    (err.status === 0 || err.status === 408 || err.status === 429 || err.status >= 500);
}

export const retryInterceptor: HttpInterceptorFn = (req, next) => {
  if (!RETRYABLE_METHODS.includes(req.method)) return next(req);
  return next(req).pipe(
    retry({
      count: RETRY_DELAYS_MS.length,
      delay: (err, retryCount) =>
        isTemporaryFailure(err) ? timer(RETRY_DELAYS_MS[retryCount - 1]) : throwError(() => err),
    }),
  );
};
```

`src/app/core/http/problem-details.interceptor.ts`
```ts
export const problemDetailsInterceptor: HttpInterceptorFn = (req, next) =>
  next(req).pipe(
    catchError((err: unknown) =>
      throwError(() => (err instanceof HttpErrorResponse ? toApiError(err) : err)),
    ),
  );
```

`src/app/auth/auth.interceptor.ts` (from Day 14, unchanged): adds `Authorization: Bearer <token>`.

`src/app/app.config.ts`
```ts
// auth → problemDetails → retry → network
// - auth first: every attempt, including retries, carries the Bearer header.
// - retry innermost: it must see the RAW HttpErrorResponse to read .status.
// - problemDetails outside retry: it maps only the FINAL error, once.
provideHttpClient(withInterceptors([authInterceptor, problemDetailsInterceptor, retryInterceptor])),
```

### Phase 2: consumers updated

- `quote-list`: `error: (err: ApiError) => this.error.set(\`Could not load quotes. ${err.message}\`)`
- `quote-detail`: `status === 404` → not found; otherwise shows `err.message`.
- `quote-form` + `quote-form-signal`: 401/403 by `status`; 400 from `err.fieldErrors`, skipping empty `[]`
  arrays; unknown keys → form-level.
- `login-form`: 401 → "Email or password is wrong."; otherwise `err.message`.
- All four component specs now register `problemDetailsInterceptor`, so tests see the same `ApiError` the app does.

### Phase 2 tests
- `core/api-error.spec.ts`: mapping, using the REAL bodies from Phase 1 (page=0, size=101, middleware 500, empty 404, status 0).
- `core/http/http-pipeline.spec.ts`: the full chain in app order with fake timers: 503 → 503 → 200 at exactly
  300 ms / 600 ms; status 0 gives up after 2 retries; 400, 404 and POST are not retried; Bearer header on every retry.
- First run: **54 passed**; contract tests still **6/6**.

### Assumptions not in the brief
- `ApiError.message` for a 401 with no body is `HTTP 401`. Callers branch on `status`, never show it.
- The list prefixes the friendly message with "Could not load quotes."
