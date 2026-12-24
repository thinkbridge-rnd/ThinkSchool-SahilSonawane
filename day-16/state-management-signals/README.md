# Day 16 Task 2: State management, signals first

An agent moved the quotes feature's **server state** out of the components and into one signal-based
store service, from my brief, against my real Week-1 API. I verified it in the browser and in tests,
caught one wrong assumption and had it fixed.

- Brief + the agent's output: [agent-output.md](agent-output.md)
- The bug and the fix: [agent-fix-output.md](agent-fix-output.md)
- App: `quotes-ui/` (copy of Day 16 Task 1). Backend: `day-12/piece2/QuotesApi` on `http://localhost:5115`,
  proxied as `/api`.

## My API contract (what the store depends on)

| Endpoint | Response | Used by |
|---|---|---|
| `GET /api/quotes?page=N&size=10` | 200 `Quote[]`, a **plain array**: `[{ id, author, text, ownerId }]`. No total. Bad page/size → 400 ValidationProblemDetails, e.g. `{ title: "Invalid pagination parameters.", errors: { page: ["Page must be at least 1."], size: [] } }` | `loadPage()` |
| `GET /api/quotes/{id:int}` | 200 `Quote`, or 404 with an **empty body** | `getQuote()` |
| `POST /api/quotes` `{ author, text }` | **200** (not 201) with the saved `Quote` and its new `id`. Needs a Bearer token with `quotes.write`; 401/403 otherwise | `create()` |

`id` is the only identifier: the cache is keyed by it. `size` is limited by `Paging:MaxPageSize` (100).

## What changed

**Before:** each component kept its own data. `QuoteList` had `quotes`/`loading`/`error` signals and was
destroyed by the router whenever I opened a quote, so Back sent `GET /api/quotes` again. `QuoteDetail`
always called `GET /api/quotes/{id}`, even right after the list had that quote.

**After:** [quotes.store.ts](quotes-ui/src/app/quotes/quotes.store.ts), one `providedIn: 'root'` service:

| Part | What |
|---|---|
| State | ONE private `signal<{ page, quotes, loading, error }>`, so every update is atomic |
| Read-only API | `page`, `quotes`, `loading`, `error`, `isEmpty`, `isLastPage`, all `computed()` (no `.set()` for components) |
| `loadPage(page)` | Skips the request if that page is already loaded or loading. Cancels the previous request, so the latest page wins |
| `getQuote(id)` | From the store if a page or a create already had it; else `GET /api/quotes/{id}`, then remembered |
| `create(body)` | POST, remember the new quote, reload the loaded page. Never pushes the quote into the page by hand (the server decides its page; pushing would make a page of 11) |
| Session | The cache belongs to one login: a token change empties it (the fix) |

**What stayed in the components (not store state):**
- the page **number**: in the URL (`/quotes?page=2`, the Task 1 fix)
- the author filter: UI state for `QuoteList` only
- form values, submitting, field errors: `QuoteForm`
- the detail's loading / not-found / error state machine: `QuoteDetail`

## Verification log

Browser checks against the real API (Chrome, Network tab on Fetch/XHR, cache disabled):

| # | State / edge | What I did | What I saw |
|---|---|---|---|
| A1 | Loading | Slow 3G, Next | "Loading quotes…" ✅ |
| A2 | Loaded | Page 1 | `GET /api/quotes?page=1&size=10` → 200, array of `{ id, author, text, ownerId }` ✅ |
| A3 | Empty / last page | Next until disabled | Page 6, "Showing 2 of 2 on this page", Next disabled ✅ |
| A4 | Error (real 400) | `MaxPageSize` = 5 in the API's appsettings, Next | "Could not load quotes. Size must be between 1 and 5.", status 400 ✅ (reverted to 100) |
| A5 | Error (API down) | Stopped the API, Next | 3 attempts (1 + 2 retries), "Could not load quotes. Can't reach the server. Check your connection and try again." ✅ |
| B1 | Back from a quote | Page 1 → open a quote → browser Back | List shown, **no** new request ✅ |
| B2 | Back keeps the page | Page 2 → quote → Back | Page 2, **no** request ✅ |
| B3 | Detail from the store | Click a quote in the list | **No** `GET /api/quotes/{id}` ✅ |
| B4 | Forward | Browser Forward from page 1 | Worked ✅ |
| C1 | **Concurrent loads** | Pages 1→2→3, Slow 3G, Back twice fast | `page=2` **(canceled)**, page 1 shown and the URL is `/quotes` (= page 1) ✅ |
| C2 | **Save while loading** | Slow 3G, Next, Save during "Loading quotes…" | Worked as expected ✅ |
| E1 | **Log out → log in** | Page 1 → Log out → log in | Before the fix: found by reading the code (no request, old session's data). **After the fix: one new `GET /api/quotes?page=1&size=10`** ✅ |

Not run in the browser: D1/D2 (create), E2 (second tab), F1 (expired token), G (axe). Create is
covered by the store tests below; the form's own checks were done on Day 14.

Tests: **74 passed** (61 from Task 1 + 13 store tests, including the regression test for the fix).
The store tests cover loading, the real 400 body, empty, concurrent loads (page 2 cancelled, a late page 2
can't overwrite page 3), no request for a loaded page, retry after an error, detail from the store,
create reloads the page, a failed create changes nothing, read-only state, and logout → login.

## The bug I caught

**The store's cache outlived the login session.** `providedIn: 'root'` means the store lives as long as
the app, and nothing ever emptied it. After Log out → Log in, `/quotes` sent no
`GET /api/quotes?page=1&size=10` and showed the previous session's list, and the detail came from the old
`byId` cache with no `GET /api/quotes/{id}`. The fix: the store remembers the token its cache was filled
under, and a token change (Log out, 401 session expired, new login) empties it and cancels any request in
flight. Details: [agent-fix-output.md](agent-fix-output.md).

## When I'd move to SignalStore or NgRx

> **Signals + a service (what this app uses)** as long as the state belongs to one feature, only a few
> components read it, and it changes in one or two places. Here that is one store for quotes with three
> methods, and I can read every state change in one file.
>
> **`@ngrx/signals` SignalStore** when I write the same store a second time. If collections or authors need
> the same page + loading + error + cache-by-id + cancel-stale-request code, I'd rather use `withState`,
> `withComputed`, `withMethods` and `withEntities` than copy it.
>
> **NgRx Store** only when several features change the same data and I need to answer "why did this state
> change?" (an action log, Redux DevTools, time travel), or when we need optimistic updates with rollback
> across features. For one feature that is boilerplate without benefit.

## What breaks if my Week-1 API contract changes

| Change | What breaks |
|---|---|
| List wrapped (`{ items, total }`) | `quotes` is no longer an array: the list and `byId` filling break. `isLastPage` could then use `total` instead |
| `id` renamed (e.g. `quoteId`) | `byId` is keyed by `undefined`: every detail sends a GET (no cache hit), links go to `/quotes/undefined` |
| Default ordering changes (newest first) | Nothing breaks; a new quote shows on page 1 instead of the last page |
| `MaxPageSize` drops below 10 | Every `loadPage` returns 400 → "Could not load quotes. Size must be between 1 and N." |
| `POST` stops returning the quote body | `create` can't remember the new quote; the detail page sends a GET (or breaks if `id` is missing) |
| `POST` returns 201 instead of 200 | Nothing: both are success |
| Detail route moves (`/api/v2/quotes/{id}`) | Only uncached quotes break: "Quote not found". Quotes from a loaded page still open, which can hide the problem |
| A quote can be edited/deleted elsewhere | The store shows the cached version until that page is loaded again |

## Run it

```powershell
# terminal 1
cd C:\Thinkschool\day-12\piece2\QuotesApi; dotnet run
# terminal 2
cd C:\Thinkschool\day-16\state-management-signals\quotes-ui
npm install
npm test     # 74 tests
npm start    # http://localhost:4200
```
