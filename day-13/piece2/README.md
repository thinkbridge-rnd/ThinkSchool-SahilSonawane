# Day 13 Task 2: Quote detail view with a race-safe load, verified

The Task 1 Angular quote list now has a **detail view**: click a quote and it loads from my real Week-1 API.
An AI agent wrote the code from my brief. I reviewed it, made it fix one wrong assumption, and verified
every state (loading, error, not found, empty, and the stale-response race) in tests and in the browser.

## What's here

| Path | What |
|---|---|
| `quotes-ui/` | Angular 21 app (standalone, **zoneless**, signals) |
| `agent-output.md` | My brief + the agent's first output, verbatim |
| `agent-fix-output.md` | My fix request + the agent's fix, verbatim |

The API is **not** copied here. It runs from `day-5/piece6/QuotesApi` (my Week-1 API) on `http://localhost:5115`.
The Angular dev server proxies `/api` to it (`quotes-ui/proxy.conf.json`), so the app uses relative URLs and
there is no CORS setup.

## API used

| Endpoint | Response |
|---|---|
| `GET /api/quotes?page={page}&size=10` | 200, `[{ "id", "author", "text", "ownerId" }]`; `[]` past the last page |
| `GET /api/quotes/{id}` | 200 with one quote, or **404 with an empty body** |

Both endpoints are anonymous, so no login is needed.

## Files in `quotes-ui/src/app`

| File | Role |
|---|---|
| `quote.ts` | `Quote` interface: `id`, `author`, `text`, `ownerId` |
| `quotes.service.ts` | `getQuotes(page, size)` and the new `getQuote(id)` |
| `quote-list.ts` | Task 1 list + `selectedId` (a `model()`), highlighted selected card |
| `quote-detail.ts` | **New.** Detail card: one `DetailState` union, `switchMap` load, Try again |
| `quote-detail.spec.ts` | **New.** 6 tests: idle, 200, 404, 500, retry, race |
| `app.ts` / `app.html` / `app.css` | Header + two-column layout (one column on narrow screens) |

## How the race is handled

```ts
readonly state = toSignal(
  merge(toObservable(this.quoteId), this.retry$.pipe(map(() => this.quoteId()))).pipe(
    switchMap(id => (id === null ? of(IDLE) : this.load(id))),
  ),
  { initialValue: IDLE },
);
```

- When a new id arrives, `switchMap` **unsubscribes from the previous request**, and HttpClient aborts it.
- A late answer for an old selection never reaches the view, so **the latest click always wins**.
- `retry$` goes into the same `switchMap`, so a retry is race-safe too.

## Bug caught in review and fixed

- **The bug:** the error state said *"Select the quote again to retry"*, but that did nothing. Re-selecting
  sets the same value on the `selectedId` signal. Signals don't notify on an equal value, so no new request
  was sent. The agent had assumed that re-selecting reloads.
- **The fix:** a **Try again** button pushes a `retry$` Subject, merged into the same `switchMap`.
- **The new test:** 500 → Try again → new `GET /api/quotes/1` → 200 → quote shown.

Also checked in review:
- field names match the API
- no `any`: Task 1's `$any($event.target)` was replaced with a typed `onFilterInput(event: Event)`
- errors are typed as `HttpErrorResponse`
- no swallowed errors: every failure ends in a visible state
- 404 is detected by status only, and the empty body is never read

## Verification

| State | How | Result |
|---|---|---|
| Loading | DevTools throttling, click a quote | Shimmer placeholder ✅ |
| Loaded | Click a quote | Text, author, `#id` ✅ |
| Not found | `curl.exe -i http://localhost:5115/api/quotes/999999` → `404`, `Content-Length: 0`; unit test | "Quote not found" ✅ |
| Error | Stop the API, click a quote | "Could not load the quote (HTTP 504)" (from the dev proxy) ✅ |
| Retry | Restart the API, click Try again | Quote loads ✅ |
| Empty | Filter `zzz` | `No quotes match "zzz".` ✅ |
| **Race** | Custom throttle, 5,000 ms latency; click quote 1, then quote 2 | Network: **1 (canceled)**, 2 = 200; card shows quote 2 ✅ |
| Unit tests | `ng test --watch=false` | **8/8 passed** ✅ |

The race unit test selects 1, then 2, asserts `req1.cancelled === true`, answers 2, and asserts that only quote 2
is shown.

## What breaks if the API contract changes

- **Field renamed** (`text` → `body`): still compiles, but the text shows blank with no error. The interface is
  not a runtime check.
- **404 changes to another status:** "Quote not found" becomes a general error.
- **Route moves:** every call fails, and the error state shows.
- **GET requires auth:** "HTTP 401".
- **List wrapped** (`{ items, total }`): the list breaks.

## Run it

```powershell
# Terminal 1 (from C:\Thinkschool): the API
dotnet run --project day-5\piece6\QuotesApi

# Terminal 2: the app
cd day-13\piece2\quotes-ui
npm install
ng serve            # http://localhost:4200
ng test --watch=false
```

Requires Node 24 and Angular CLI 21. The local SQL Server container must be running for the API
(`docker compose up -d sqlserver` in `day-5/piece6`).
