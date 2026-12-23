# Day 15 Task 1: HttpClient + interceptors on a pinned contract — Learning Notes

## 1. What I did, in one minute

- **Directed an agent** instead of hand-writing the code. I owned the brief and the verification.
- **Phase 1:** characterization tests that pin what my real Week-1 API returns. Green **before** any UI change.
- **Phase 2:** three functional interceptors (auth header, retry with backoff on GETs, ProblemDetails →
  typed `ApiError`) and every component switched to `ApiError`.
- Verified loading / empty / 4xx / error in the browser, caught **one wrong assumption** (API down ≠ status 0
  through the dev proxy), and had it fixed.

| Part | Where |
|---|---|
| API (unchanged) | `day-5/piece6/QuotesApi` on `http://localhost:5115` |
| App | `day-15/piece1-HttpClient-Interceptors/quotes-ui` |
| Contract tests | `quotes-ui/contract/` → `npm run test:contract` |
| HTTP layer | `quotes-ui/src/app/core/` |

## 2. Characterization tests

**What:** a test that records what the system **does today**, not what I think it should do. The real
response becomes the expected value.

**Why first:** before the agent writes code that *assumes* things about my API, I have facts to check those
assumptions against.

**How I set it up:**
- `contract/quotes-api.contract.spec.ts`, **outside `src/`**, so `ng test` never needs the API running
- its own config, `vitest.contract.config.ts` (Node environment), and script, `npm run test:contract`
- plain `fetch` against `http://localhost:5115`, with no Angular involved

**What it pinned:**

| Request | Real answer |
|---|---|
| `GET /api/quotes?page=1&size=10` | 200 `[{ id, author, text, ownerId }]`. Note **`ownerId`** too, not just `{id, author, text}` |
| far page | 200 `[]` |
| `page=0` | 400 ValidationProblemDetails, `errors: { page: [...], size: [] }` |
| `size=101` | 400, `errors.size: ["Size must be between 1 and 100."]` |
| `/api/quotes/999999` | 404, **empty body** |
| `page` missing | **500**, a surprise (see 2.1) |

### 2.1 The surprise: the test did its job
- I expected a **400** for a missing `page`. The real answer was **500**.
- **Why:** in Development, minimal APIs **throw** `BadHttpRequestException` for a missing required `int`.
  My `ExceptionHandlingMiddleware` catches **every** exception and always answers 500.
- So a **client mistake looks like a server error**, and the client would retry it.
- **Rule:** a characterization test **records** the surprise. It doesn't change the expectation to what I
  believe. I pinned the 500 and wrote down the API defect. The real fix belongs in the API: catch
  `BadHttpRequestException` and use its own `StatusCode`.

## 3. ProblemDetails and ValidationProblemDetails

- **ProblemDetails** (RFC 9457) is the standard JSON error: `{ type, title, status, detail?, instance? }`,
  with `Content-Type: application/problem+json`.
- **ValidationProblemDetails** adds `errors: { field: string[] }`.
- ASP.NET adds a `traceId` (when `AddProblemDetails()` is registered).
- **My API's quirk:** it sends **every** key, even the valid one, as an empty array: `size: []`. Code that
  takes "the first message" naively gets `undefined`.

## 4. Functional interceptors and their ORDER

An `HttpInterceptorFn` is `(req, next) => next(req)`, a function that sees every request on the way out and
every response or error on the way back.

```ts
provideHttpClient(withInterceptors([authInterceptor, problemDetailsInterceptor, retryInterceptor]))
```

Requests go **left → right**. Responses and errors come back **right → left**.

| Position | Why there |
|---|---|
| `auth` first | every attempt, **including retries**, gets the Bearer header |
| `retry` innermost | it needs the **raw** `HttpErrorResponse.status`. If it were outside the mapper, it would get an `ApiError` |
| `problemDetails` between them | maps only the **final** error, **once**, after the retries are used up |

## 5. Retry with exponential backoff

```ts
retry({
  count: 2,
  delay: (err, retryCount) =>
    isTemporaryFailure(err) ? timer([300, 600][retryCount - 1]) : throwError(() => err),
})
```
- **Idempotent** = sending it twice has the same effect as once. GET and HEAD are retried. **POST is
  never retried**: if it reached the server and only the answer got lost, a retry creates a **duplicate quote**.
- **Temporary failures only:** 0 (no response), 408, 429, 5xx.
- **Never a 4xx:** the same bad request gets the same answer.
- **Backoff** (300 → 600 ms) gives a struggling server room to recover instead of hammering it.
- In the delay function, **throwing stops retrying** and passes the error on.

## 6. A typed app error

```ts
class ApiError extends Error { status; title; fieldErrors; /* message = friendly text */ }
```
- Components never parse response bodies. They read `err.message`, or branch on `err.status` (401, 404).
- Forms read `err.fieldErrors` for 400s (and skip `[]`).
- **Trap:** component specs used plain `provideHttpClient()`, so tests got a raw `HttpErrorResponse` while
  the app got an `ApiError`. That would mean green tests and a broken app. Fix: specs register the same
  `problemDetailsInterceptor`.

## 7. The bug I caught and made the agent fix

**What the agent assumed:** API down = status 0 → "Can't reach the server".

**What I saw** (API stopped, click Next): 3 attempts, each **500 with an empty body**, and the message
"Something went wrong on the server. Try again."

**Why:**
```
browser ──/api──▶ Angular dev server (proxy) ──▶ API (stopped)
```
The **proxy** answered 500 because it couldn't reach the API. The browser never sees status 0, so the user
was told the **server** failed. But the server never got the request.

**Fix:**
- My API **always** answers a real 5xx with ProblemDetails (contract test 6 proves it).
- So: **5xx without ProblemDetails = the API wasn't reached → network message.**
- A real ProblemDetails 5xx is still a server error.
- Two new tests. Re-checked: the list now says "Can't reach the server…".

**Lessons:**
- Mocked tests (`HttpTestingController`) can't show what sits **between** the browser and the API. Only the
  real stack did.
- The fix is only safe **because of the characterization test**. The contract is what lets me tell "the API
  failed" apart from "something in front of it failed".

## 8. Verification I did

| # | State | Result |
|---|---|---|
| 1 | Loading (Slow 3G) | "Loading quotes…" ✅ |
| 2 | Empty (last page) | "No quotes on this page." ✅ |
| 3 | 4xx (`MaxPageSize: 5`, no restart) | "Size must be between 1 and 5.", **one** 400, no retries ✅ |
| 4 | API stopped | 3 attempts, **bug → fixed** → "Can't reach the server" ✅ |
| 5 | Auth header | Bearer on the POST ✅ |
| 6 | Form 400 still mapped | API message under Author ✅ |
| 7 | Tests | 55 unit ✅, 6 contract ✅ |

**Trick for a real 4xx without changing code:** my API reads `Paging:MaxPageSize` through `IOptionsSnapshot`
(once per request), so editing `appsettings.json` changes the limit immediately. Set it to 5 → the list's
`size=10` gets a real 400.

## 9. Testing interceptors

- Register the **whole chain in the app's order**, not one interceptor at a time. The order is part of what
  you're testing.
- `vi.useFakeTimers()` + `vi.advanceTimersByTime(299)` → `http.expectNone(url)`, then 1 more ms →
  `expectOne`. This proves the exact backoff.
- `req.error(new ProgressEvent('error'))` simulates status 0.
- Feed the mapper the **real bodies** from the contract tests, not invented ones.

## 10. What breaks if the contract changes

- Field renamed → blank text in the UI. Contract test 1 catches it (TypeScript can't).
- Response wrapped in `{ items }` → the list breaks. Contract tests 1 + 2 catch it.
- 400 no longer ProblemDetails → message becomes `HTTP 400`. Contract test 3 catches it.
- **API 5xx stops sending ProblemDetails → real server errors show as "can't reach the server".** The fix
  depends on contract test 6.
- `page` missing fixed to 400 in the API → contract test 6 fails, so update the pin.

## 11. Commands I used

```powershell
robocopy day-14\piece2\quotes-ui day-15\piece1-HttpClient-Interceptors\quotes-ui /E /XD node_modules .angular dist
cd day-15\piece1-HttpClient-Interceptors\quotes-ui; npm install
cd day-5\piece6\QuotesApi; dotnet run
npm run test:contract
npm test
npm start
```

## 12. Interview questions to practise

1. What is a characterization test? How is it different from a normal unit test?
2. Why write it **before** the UI?
3. Your characterization test fails on the first run. Do you fix the test or the code? (Neither, at first:
   find out why, then pin the real behaviour.)
4. What is ProblemDetails? What does ValidationProblemDetails add?
5. Why retry only GET? What happens if you retry a POST?
6. Which status codes are worth retrying, and why never a 4xx?
7. Explain the interceptor order `[auth, problemDetails, retry]`. What breaks if retry is first?
8. Why must component tests register the same error interceptor as the app?
9. Through a dev proxy, why does "API down" show up as 500 instead of status 0?
10. How do you trigger a real 4xx from your API without changing code?

## 13. One-line summary

**The characterization test turned assumptions into facts: it pinned `size: []`, the empty-body 404 and a
surprise 500. That same contract made the fix for the agent's real mistake safe: through the dev proxy, "API
down" is a 500 without ProblemDetails, not status 0, so the user was being told "server error" about a server
that never got the request.**
