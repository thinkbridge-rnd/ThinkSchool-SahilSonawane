# Day 16 Task 1: Routing, lazy loading, guards

The quotes app (copied from Day 15) becomes a routed app with real URLs: lazy-loaded pages, a functional auth
guard, the quote `id` as a route param, and a View Transition between the list and a quote's detail.
An agent built it from my brief ([agent-output.md](agent-output.md)); I verified it and had one bug fixed
([agent-fix-output.md](agent-fix-output.md)).

## Backend: my Week-1 API

`day-12/piece2/QuotesApi` on `http://localhost:5115`, reached through the Angular dev proxy (`/api`).

| Endpoint | Returns | Auth |
|---|---|---|
| `GET /api/quotes?page=N&size=N` | `[{ id, author, text, ownerId }]` | anonymous |
| `GET /api/quotes/{id:int}` | one quote, or **404 with an empty body** | anonymous |
| `POST /api/quotes` | the created quote | `can-edit-quotes` |
| `POST /api/auth/login` | `{ access_token, refresh_token, expires_in }` | anonymous |

The route param is the quote's **`id`** field, a C# `int`. The API's `{id:int}` constraint only accepts whole
numbers up to 2147483647.

## Routes

| URL | Page (lazy chunk) | Guard |
|---|---|---|
| `/` | redirects to `/quotes` | – |
| `/login?returnUrl=…&expired=1` | `login-page` | – |
| `/quotes?page=N` | `quote-list-page`: the Reactive create form + the list | `authGuard` |
| `/quotes/:id` | `quote-detail-page` | `authGuard` |
| anything else | `not-found` | – |

- **Lazy loading:** every route uses `loadComponent: () => import(...)`. The `App` shell imports only `RouterOutlet`.
- **Guard:** a `CanActivateFn`. Logged out → it returns `createUrlTree(['/login'], { queryParams: { returnUrl } })`.
  After login, `LoginPage` goes back to `returnUrl`. The guard is **UX, not security**: the GET endpoints are
  anonymous, and the API protects `POST /api/quotes` itself.
- **Route param:** `withComponentInputBinding()` passes `:id` into `QuoteDetailPage.id` as a **string**.
  `parseQuoteId` accepts `1..2147483647`. Anything else shows "Invalid quote id" and sends **no** request.
  A valid id reuses the existing `QuoteDetail` (loading / "Quote not found" on 404 / error + retry).
- **List page in the URL:** `?page=N` mirrors the API's `page` param, so Back, refresh and shared links keep it.
- **View Transition:** `withViewTransitions()`. The list card and the detail card share `view-transition-name:
  quote-<id>` (unique per quote), so the card morphs into the detail. It's off under `prefers-reduced-motion`.
- **Page vs component:** each routed `-page` reads the URL and wraps a reusable component that does the UI work:
  `quote-detail-page` → `quote-detail`, `quote-list-page` → `quote-list`, `login-page` → `login-form`.

## Cleanup before submitting

- **Signal form removed.** Day 16 keeps only the Reactive create form. The Signal Forms version (and its 14
  tests) lives on in Day 14 piece 2 and Day 15.
- **One folder per component, separate files.** Every component has its own folder with `name.ts`,
  `name.html`, `name.css` and, where there is real logic to test, `name.spec.ts`, like `ng generate component`
  creates. The components use `templateUrl`/`styleUrl` instead of inline `template`/`styles`. The two forms
  have no styles of their own and point only at `shared/form.css`. No spec was added just to fill a folder.
- Both changes only moved or removed code: same routes, same IDs, same behaviour. Tests and build re-run below.

```
src/app/
├── app.ts / app.html / app.css / app.config.ts / app.routes.ts / app.spec.ts
├── auth/
│   ├── auth.service.ts, auth.interceptor(.spec).ts, auth.guard(.spec).ts
│   ├── login-form/   login-form.ts .html .spec.ts
│   └── login-page/   login-page.ts .html .css
├── core/             api-error(.spec).ts, http/ (retry + problem-details interceptors)
├── not-found/        not-found.ts .html .css
├── quotes/
│   ├── quote.ts, quotes.service.ts
│   ├── quote-list/          quote-list.ts .html .css
│   ├── quote-list-page/     quote-list-page.ts .html .css
│   ├── quote-detail/        quote-detail.ts .html .css .spec.ts
│   ├── quote-detail-page/   quote-detail-page.ts .html .css .spec.ts
│   └── quote-form/          quote-form.ts .html .spec.ts + trimmed-length.validator.ts
└── shared/form.css
```

## Verification log

**Tests:** `npm test` → **75 passed** during verification (guard 2, id parser 9, routing 12, plus the Day 15
suites). After the cleanup: **61 passed** (75 − the Signal form's 14 tests; one routing assertion about the
hidden Signal form was removed).

**Build:** `npm run build` (during verification) → the "Lazy chunk files" section lists `quote-list-page` (50.73 kB),
`quote-detail-page` (6.82 kB), `login-page` (5.85 kB) and `not-found` (667 bytes), plus two shared chunks.
The initial bundle is 258.92 kB.

**Browser** (day-12 API running, DevTools Network open):

| # | Check | What I did | What I saw |
|---|---|---|---|
| 1 | Guard redirect | Opened `/quotes` logged out | Redirected to `/login?returnUrl=%2Fquotes` |
| 2 | Guard pass + returnUrl | Logged in from there | Landed on `/quotes`, and the list loaded |
| 3 | **Lazy chunk** | Cleared Network on `/quotes`, clicked a quote | A new `chunk-….js` appeared **only when I clicked a quote**, plus `GET /api/quotes/{id}` |
| 4 | View Transition | Clicked a quote, then went back | Animated card → detail and back |
| 5 | Valid param | `/quotes/{real id}` | The quote shows; one `GET /api/quotes/{id}` |
| 6 | Missing quote | `/quotes/999999` | "Quote not found" (the API's empty-body 404) |
| 7 | **Invalid param** | Typed `/quotes/abc` | The reload logged me out → login with `returnUrl=/quotes/abc` → after login: **"Invalid quote id"**, no API request |
| 8 | Unknown route | Typed `/nope` | "Page not found" (no guard). "Go to the quotes" → login, because typing the URL had reloaded the app and cleared the in-memory token |
| 9 | Refresh on detail | F5 on a quote | Redirected to login (the token is in memory only) |
| 10 | **Back keeps the page** | Next → page 2, opened a quote, browser Back | **Before the fix: page 1.** After the fix: `/quotes?page=2`, page 2 |

**Why typing a URL logs you out:** typing a URL or pressing F5 reloads the whole app. The access token lives
only in memory (the Day 14 design), so every reload starts logged out and the guard sends you to `/login`
with the URL you wanted. Moving through the app's own links doesn't reload, so you stay logged in.

## The bug I caught

The agent kept the list's page as `signal(1)` inside `QuoteList`. With routing, opening `/quotes/5` destroys
the list page, so Back recreated it on page 1, sending `GET /api/quotes?page=1&size=10` instead of `page=2`.
Fixed by putting the page in the URL (`/quotes?page=2`, the same `page` the API takes), with 2 regression tests.
The details are in [agent-fix-output.md](agent-fix-output.md).

## What breaks if the API's detail route or id field changes

| Change in the API | What breaks in the app |
|---|---|
| Detail route moves (`/api/quotes/{id}` → `/api/v2/quotes/{id}`) | Every detail page gets a 404 → "Quote not found" for every quote. The list still works, and nothing fails at build time. |
| `id` becomes a GUID | `parseQuoteId` rejects every real id → "Invalid quote id" everywhere. `Quote.id: number` is wrong, and TypeScript can't see it. |
| `id` renamed (e.g. `quoteId`) | `q.id` is `undefined` → every card links to `/quotes/undefined` → "Invalid quote id". The `view-transition-name` becomes `quote-undefined` on every card: duplicate names, so the browser skips the transition and logs an error. |
| `id` becomes a `long` (bigger than int) | Ids above 2147483647 are rejected by `MAX_QUOTE_ID`, even though the API would accept them. |
| Detail endpoint requires auth | Fine while logged in (the interceptor adds the Bearer header). An expired token → 401 → the detail shows the error card instead of going to login. |
| List `page` renamed or made 0-based | `?page=N` no longer matches the API: off-by-one pages, or a 400 "Page must be at least 1." |

The id rule (`1..2147483647`, digits only) is copied from the API's `{id:int}`, so the client and the API must
change together.

## Run it

```powershell
# Terminal 1: the API
cd C:\Thinkschool\day-12\piece2\QuotesApi; dotnet run

# Terminal 2: the app (http://localhost:4200, log in as test@example.com)
cd C:\Thinkschool\day-16\routing-lazingloads-gaurds\quotes-ui
npm install
npm start

npm test          # 61 tests
npm run build     # check "Lazy chunk files"
```
