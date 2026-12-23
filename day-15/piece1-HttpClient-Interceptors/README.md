# Day 15 Task 1: HttpClient + functional interceptors, on a pinned API contract

An agent did the work in two phases, from my brief. **Phase 1:** characterization tests that pin what my
real Week-1 API returns, green before any UI change. **Phase 2:** three functional interceptors (auth
header, retry-with-backoff on idempotent GETs, ProblemDetails → typed `ApiError`) and every component
updated to use them. I verified it in the browser against the real API, caught one wrong assumption, and
had it fixed.

| File | What |
|---|---|
| `agent-output.md` | (1) My brief + (2) the agent's output: contract test, interceptors, error mapping |
| `agent-fix-output.md` | The bug, my fix request, the fix + tests |
| `quotes-ui/contract/` | Characterization tests (`npm run test:contract`) |
| `quotes-ui/src/app/core/` | `api-error.ts`, `http/retry.interceptor.ts`, `http/problem-details.interceptor.ts` |

## The contract (pinned by `contract/quotes-api.contract.spec.ts`, 6/6 green)

My Week-1 API is `day-5/piece6/QuotesApi` on `http://localhost:5115`.

| # | Request | Real response |
|---|---|---|
| 1 | `GET /api/quotes?page=1&size=10` | 200, `[{ id: number, author, text, ownerId }]`, exactly these keys, at most 10 |
| 2 | `GET /api/quotes?page=100000&size=10` | 200 `[]` |
| 3 | `GET /api/quotes?page=0&size=10` | 400 `application/problem+json`, ValidationProblemDetails: `title: "Invalid pagination parameters."`, `errors: { page: ["Page must be at least 1."], size: [] }`, `type`, `traceId` |
| 4 | `GET /api/quotes?page=1&size=101` | 400, `errors: { page: [], size: ["Size must be between 1 and 100."] }` |
| 5 | `GET /api/quotes/999999` | 404, **empty body** |
| 6 | `GET /api/quotes?size=10` (no page) | **500** ProblemDetails `"An unexpected error occurred."` (see below) |

**Surprise from the first run (test 6):** I expected 400. In Development, minimal APIs throw
`BadHttpRequestException` for a missing `int page`, and the API's `ExceptionHandlingMiddleware` turns every
exception into a 500. So a client mistake is reported as a server error. I pinned it as-is: it's a known API
defect, and fixing it belongs in the API. The app never sends a request without `page`.

## The HTTP layer

```
component ─▶ authInterceptor ─▶ problemDetailsInterceptor ─▶ retryInterceptor ─▶ dev proxy ─▶ API
```

| Interceptor | Does |
|---|---|
| `authInterceptor` | `Authorization: Bearer <token>` on every request, including retries |
| `retryInterceptor` (innermost) | **GET/HEAD only**; status 0 / 408 / 429 / 5xx only; 2 retries at **300 ms → 600 ms**. Never 4xx, never POST. Must see the raw `HttpErrorResponse.status`. |
| `problemDetailsInterceptor` | final error → `ApiError { status, title, fieldErrors, message }` with a friendly `message` |

Friendly message rules (`toApiError`): status 0 → network; ProblemDetails with `errors` → first
**non-empty** message (my API sends `size: []`); ProblemDetails without `errors` → `detail`; 404 empty body →
"Not found."; **5xx without ProblemDetails → network** (the fix below); otherwise `title`.

Consumers (`quote-list`, `quote-detail`, `quote-form`, `quote-form-signal`, `login-form`) receive `ApiError`
only. Their specs register the same `problemDetailsInterceptor`, so tests and app see the same error type.

**Both create-quote forms side by side.** The Reactive Forms version (Day 14 Task 1) and the Signal Forms
version (Day 14 Task 2) render next to each other (stacked below 860 px). Both go through the same HTTP layer
and read the same `ApiError.fieldErrors`. To share one page, the Signal form's IDs are prefixed `signal-`
(`signal-quote-author`, …). With duplicate IDs, `label[for]` and `aria-describedby` would resolve to the
*other* form's elements. `app.spec.ts` checks that no ID appears twice.

## Verification log

**Tests:** `npm test` → **55 passed** (Day 14's 40 + 15 new). `npm run test:contract` → **6 passed**.

**Browser**, Chrome against the real API through the dev proxy:

| # | State | What I did | What I saw |
|---|---|---|---|
| 1 | **Loading** | Slow 3G, reload, log in | "Loading quotes…" |
| 2 | **Empty** | Next → to the last page | "No quotes on this page." |
| 3 | **4xx → friendly message** | `appsettings.json` → `Paging:MaxPageSize: 5`, saved with no restart (`IOptionsSnapshot`), clicked Next | "Could not load quotes. **Size must be between 1 and 5.**". Network: **one** 400, **no retries**. Reverted to 100. |
| 4 | **Error + retry** | API stopped, clicked Next | **3 attempts**, each **500 with an empty body** from the dev proxy. Before the fix: "Something went wrong on the server. Try again." After: "Could not load quotes. **Can't reach the server.** Check your connection and try again." |
| 5 | Auth header | Saved a quote, inspected the POST | `Authorization: Bearer …` |
| 6 | Form regression (400 via `fieldErrors`) | Temporarily `AUTHOR_MIN = 1` in `quote-form-signal.ts`, saved Author `a` | The API's real 400 message under Author. Reverted. |
| 7 | Both forms side by side | Clicked the Signal card's "Author" label; empty submit in each card; axe scan | Focus lands in the right card's input; each card shows only its own errors; **axe: 0 issues** |

## The bug I caught

The agent assumed **API down = status 0**. Through the Angular dev proxy, a stopped API gives **500 with an
empty body**, so the user was told "Something went wrong on the server" about a server that never got the
request.

**Fix:** my API always answers a real 5xx with ProblemDetails (contract test 6 proves it), so a 5xx
**without** ProblemDetails now means the API wasn't reached → network message. Two new tests cover it.
Re-checked in the browser. Details: `agent-fix-output.md`.

## What breaks if the contract changes

| Change in the API | What breaks | Caught by |
|---|---|---|
| Field renamed (`text` → `body`) | List and detail show blank text. TypeScript can't see it: `Quote` is only a promise. | Contract test 1 (exact key set) |
| New field added (`createdAt`) | Nothing in the UI | Contract test 1 fails: decide whether to accept it |
| Response wrapped (`{ items, total }`) | The list breaks (expects an array) | Contract tests 1 + 2 |
| Valid keys no longer sent as `[]` | Nothing (empty arrays are skipped anyway) | Contract tests 3 + 4 |
| Error keys or messages reworded | The friendly message changes text; nothing crashes | Contract tests 3 + 4 |
| 400 stops being ProblemDetails (plain text) | Message falls back to `HTTP 400` | Contract test 3 (content type) |
| API 5xx stops sending ProblemDetails | **A real server error would show as "Can't reach the server"**: the fix depends on this | Contract test 6 |
| `page` missing → fixed to 400 in the API | Nothing breaks; it would just stop being retried | Contract test 6 fails: update the pin |
| `MaxPageSize` lowered below 10 | Real 400 → friendly message (as in row 3) | Contract test 4 (names the limit) |
| Route moves (`/api/v2/quotes`) | Every call 404s → "Not found." | Contract tests 1–6 |

The contract tests are the **early warning**: run `npm run test:contract` against a new API version before
shipping the UI.

## Run it

```powershell
cd day-5\piece6\QuotesApi; dotnet run                                   # terminal 1
cd day-15\piece1-HttpClient-Interceptors\quotes-ui; npm install; npm start  # terminal 2
npm test                 # unit tests (no API needed)
npm run test:contract    # characterization tests (API must be running)
```
