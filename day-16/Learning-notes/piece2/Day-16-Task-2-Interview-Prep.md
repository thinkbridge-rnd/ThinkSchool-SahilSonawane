# Day 16 Task 2: State management with signals (interview prep)

The goal: after reading this you can (a) explain every line of the store, (b) trace any user action
from the click to the API and back, (c) defend each design choice, and (d) make the changes an
interviewer is likely to ask for, live.

All paths are under `day-16/state-management-signals/quotes-ui/src/app/`. Line numbers are from the
final code. Backend: `day-12/piece2/QuotesApi` (http://localhost:5115, proxied as `/api`).

**How to use it:** read parts 1–3 once to get the picture. Then open the code next to part 4 and follow
each flow with your finger. Then cover the answers in part 9 and answer out loud. Then do the drills
in part 10 without looking.

---

## Part 1. The problem we solved, in one picture

### Before (Day 16 Task 1): every component had its own data

```
QuoteList         → its own quotes, loading, error signals → GET /api/quotes?page=1
   (click a quote: the router DESTROYS QuoteList, so its signals are gone)
QuoteDetail       → GET /api/quotes/5   (even though the list already had quote 5)
   (press Back: a NEW QuoteList is created, starting empty)
QuoteList         → GET /api/quotes?page=1 AGAIN
QuoteForm         → POST /api/quotes, but the list doesn't know a quote was added
```

Three problems:
1. **Wasted requests:** the same data is fetched again and again.
2. **Lost data:** leaving a page throws the data away.
3. **No sharing:** the form can't tell the list "I added one".

### After (Task 2): one shared store

```
                 ┌──────────── QuotesStore (ONE for the whole app) ─────────────┐
QuoteList  ───►  │ loadPage(page)   state:  { page, quotes, loading, error }    │
QuoteDetail ──►  │ getQuote(id)     byId:   Map<id, Quote>   (cache)            │ ──► QuotesService ──► HttpClient ──► interceptors ──► API
QuoteForm  ───►  │ create(body)     cachedFor: token  (whose data is this?)     │
                 └───────────────────────────────────────────────────────────────┘
   components READ: store.quotes(), store.loading(), store.error(), store.isLastPage()   (read-only)
```

- **Back:** the store still has page 1 → **no request**.
- **Clicking a quote:** the store already has quote 5 → **no request**.
- **Saving a quote:** the store reloads the list page → the list is up to date.

**The task's main idea, "signals first":** we did this with plain Angular signals and a service. We did
**not** add NgRx, because the app is small. Part 8 is the rule for when that changes.

---

## Part 2. Angular basics you need (beginner level)

You must be able to explain each of these in one or two sentences.

| Concept | What it is | Where in our code |
|---|---|---|
| **Component** | A class plus an HTML template: one piece of the screen | `QuoteList`, `QuoteForm`, `QuoteDetail` |
| **Template** | The component's HTML. `{{ x() }}` shows a value, `(click)="f()"` handles an event, `[disabled]="x()"` sets a property | `quote-list.html` |
| **Service** | A class with no screen, for logic and data. Marked `@Injectable` | `QuotesService`, `QuotesStore`, `AuthService` |
| **Dependency Injection (DI)** | Angular creates objects for you and hands them over. You don't write `new QuotesStore()` | `inject(QuotesStore)` |
| **`inject()`** | The function that asks DI for an object. Works in field initialisers and constructors | `quote-list.ts:12` |
| **`providedIn: 'root'`** | "Create ONE of these for the whole app, the first time someone asks." A **singleton** | `quotes.store.ts:31` |
| **`signal(x)`** | A box holding a value. Read with `s()`, write with `s.set(v)` or `s.update(fn)`. Anything that read it updates when it changes | `quotes.store.ts:36` |
| **`computed(() => …)`** | A **read-only** value worked out from other signals. Recalculated automatically. Has **no** `.set()` | `quotes.store.ts:39-48` |
| **`effect(() => …)`** | Runs code (a side action) whenever the signals it reads change | `quote-list.ts:41` |
| **`untracked(() => …)`** | Inside an effect: "run this, but don't subscribe to the signals it reads" | `quote-list.ts:43` |
| **`input()` / `output()`** | A component's parameters in (from the parent) and events out (to the parent) | `quote-list.ts:18-19` |
| **Observable** (RxJS) | A stream of values that arrive later, such as an HTTP response. Nothing happens until someone calls `.subscribe()` | `quotes.service.ts` |
| **`.subscribe({ next, error })`** | Start the Observable and handle the result. Returns a `Subscription` | `quotes.store.ts:121` |
| **`subscription.unsubscribe()`** | Stop listening. For HttpClient, this **cancels the HTTP request** | `quotes.store.ts:118` |
| **`pipe(...)`** | Chain operators that transform an Observable | `quotes.store.ts:77` |
| **`of(x)`** | An Observable that immediately gives `x`. Used to return cached data in the same shape as an HTTP call | `quotes.store.ts:75` |
| **`tap(fn)`** | Run a side action on each value without changing it ("remember it") | `quotes.store.ts:77, 88` |
| **Zoneless** | Angular 21 doesn't watch every browser event. It updates the screen when **signals** change. That's why all screen state is in signals | the whole app |

**Zoneless, in one line:** when a signal a template reads changes, Angular knows exactly which component
to redraw. That's why the store keeps its state in a **signal**, not in a plain field: a plain field
change would never reach the screen.

---

## Part 3. How the app starts (once, before any flow)

```
main.ts
  bootstrapApplication(App, appConfig)              ← start Angular with the App component
     │
app.config.ts
  provideRouter(routes, withComponentInputBinding(), withViewTransitions())
  provideHttpClient(withInterceptors([auth, problemDetails, retry]))
     │
app.routes.ts
  ''           → redirect to /quotes
  /login       → LoginPage            (lazy)
  /quotes      → authGuard → QuoteListPage   (lazy)
  /quotes/:id  → authGuard → QuoteDetailPage (lazy)
  **           → NotFound
     │
app.ts / app.html
  header (+ Log out button if auth.isLoggedIn()) + <router-outlet />
```

- **`withComponentInputBinding()`:** the router puts URL values into component inputs.
  `?page=2` becomes `QuoteListPage.page`, and `:id` becomes `QuoteDetailPage.id`.
- **The store isn't created here.** `providedIn: 'root'` creates it **lazily**, the first time a
  component calls `inject(QuotesStore)`. In our app that's when `QuoteListPage` first appears.
- **Interceptors** run on every HTTP request:
  - `auth` adds `Authorization: Bearer <token>`
  - `retry` retries GETs on 5xx/0
  - `problemDetails` turns any error into an `ApiError` with a friendly `.message`

---

## Part 4. Execution flows, start to end

Follow each with the code open. **These flows are what interviewers ask: "what happens when…?"**

### Flow A. Log in, then the list's first load

1. The user opens `/quotes`. **`auth.guard.ts:12`** finds `isLoggedIn()` false and returns a
   `UrlTree` to `/login?returnUrl=/quotes`.
2. The user logs in. **`auth.service.ts:22-26`** POSTs `/api/auth/login` and stores `access_token` in
   the `accessToken` signal. `token()` is now `"tokenA"`.
3. The router goes back to `/quotes`. The guard passes. `QuoteListPage` is lazily loaded and created.
4. **`quote-list-page.ts:24-25`**: there's no `?page`, so `page()` is `undefined` and
   `parsePage(undefined)` gives `1`. So `pageNumber()` is `1`.
5. **`quote-list-page.html:6`** passes it down: `<app-quote-list [page]="pageNumber()" …>`.
6. `QuoteList` is created:
   - **`quote-list.ts:12`** `inject(QuotesStore)`. This is the first time, so Angular **creates the
     store** now with `state = INITIAL` (`page: null`).
   - **`quote-list.ts:22-25`** `quotes`/`loading`/`error`/`isLastPage` now **point at** the store's
     computed signals.
7. **`quote-list.ts:41-44`**, the effect: it reads `this.page()` (1) and calls `store.loadPage(1)`.
8. **`quotes.store.ts:61`** `loadPage(1)`:
   - line 62 `dropCacheIfSessionChanged()`: `token()` is `"tokenA"` and `cachedFor` is `null`, so
     they differ. Set `cachedFor = "tokenA"` and reset everything (empty anyway).
   - line 64: `s.page` is `null`, not 1, so **don't skip**.
   - line 67 `fetch(1)`.
9. **`quotes.store.ts:115`** `fetch(1)`:
   - line 118: no old request to cancel.
   - line 119: state becomes `{ page: 1, quotes: [], loading: true, error: null }`.
   - The signal changed → `store.loading()` is true → **`quote-list.html:12`** shows "Loading quotes…".
   - line 121: `quotesService.getQuotes(1, 10).subscribe(...)`.
10. **`quotes.service.ts:10-12`** builds `GET /api/quotes?page=1&size=10`. HttpClient sends it through
    the interceptors: **`auth.interceptor.ts`** adds the Bearer header, then the request goes out.
11. The API answers `200 [ {id, author, text, ownerId}, … ]` (10 items).
12. Back in `fetch`, `next` (line 122):
    - line 123: each quote goes into `byId`: `1 → quote1`, …, `10 → quote10`.
    - line 124: state becomes `{ page: 1, quotes: [10 items], loading: false, error: null }` in **one**
      update.
13. The signal changed, so every `computed` that reads it recalculates. `QuoteList`'s template shows
    the 10 cards. `isLastPage()` is `10 < 10`, false, so Next is enabled.

### Flow B. Click "Next →"

1. **`quote-list.html:50`** `(click)="next()"`. **`quote-list.ts:59`** emits `pageChange(2)`.
2. **`quote-list-page.ts:27-30`** `onPageChange(2)` navigates to `/quotes?page=2`.
3. The URL changed, so the router updates the input: `page()` becomes `"2"` and `pageNumber()`
   becomes `2`.
4. `QuoteList`'s `page` input is now `2`, so **the effect runs again** (it read `this.page()`).
5. `store.loadPage(2)`: page 1 ≠ 2, so `fetch(2)`. From here it's Flow A, steps 9–13 again.

**Why the button doesn't call the store directly:** the **URL owns the page number** (the Task 1 fix).
The button only asks for a page change; the URL changes; the input changes; the effect loads. That
keeps Back, Refresh and shared links correct.

### Flow C. Click a quote: the cache hit (no request)

1. **`quote-list.html:26`** `[routerLink]="['/quotes', q.id]"` navigates to `/quotes/5`.
2. The router **destroys** `QuoteListPage` and `QuoteList`. **The store is NOT destroyed**, because
   it's root.
3. `QuoteDetailPage` is created. `id()` is `"5"`, and `parseQuoteId("5")` gives `5`.
4. **`quote-detail-page.html:4-5`** `<app-quote-detail [quoteId]="5" />`.
5. **`quote-detail.ts:34-39`**: the `quoteId` input becomes an Observable (`toObservable`); `switchMap`
   calls `load(5)`.
6. **`quote-detail.ts:48`** `store.getQuote(5)`.
7. **`quotes.store.ts:71`** `getQuote(5)`:
   - the session is the same, so nothing is dropped
   - line 73: `byId.get(5)` returns quote 5, which page 1 stored there in step 12 of Flow A
   - line 75: `return of(quote5)`, so **no HTTP request**
8. Back in `load`: `startWith(loading)` emits "loading", then `of` emits the quote right away, so
   `map` gives `{ status: 'loaded', quote }`. `toSignal` makes it a signal and the template shows the
   quote. (It happens so fast that "loading" never shows on screen.)

### Flow D. Press Back: no request

1. The browser goes back to `/quotes?page=2`. A **new** `QuoteListPage` and a **new** `QuoteList` are
   created.
2. The new `QuoteList` points at the **same store**, which still holds page 2, so cards show
   **immediately**.
3. The effect calls `store.loadPage(2)`. **`quotes.store.ts:64`**: `s.page === 2 && !s.error`, so it
   **returns**. No request. That's your check B1.

### Flow E. Pressing fast: the latest request wins (cancel)

1. On Slow 3G, page 3: Back, then Back again quickly.
2. `loadPage(2)` → `fetch(2)` → request R2 starts. `this.request = R2`.
3. Before R2 answers: `loadPage(1)` → `fetch(1)` → **line 118 `this.request?.unsubscribe()`** cancels
   R2. The Network tab shows **(canceled)**, which is your check C1. Then R1 starts.
4. Only R1's `next` can run, so the list shows page 1, matching the URL.

**Why this matters:** without the cancel, R2 could arrive **after** R1 and overwrite page 1 with page
2's data while the URL says page 1. This is called a **race condition** (or a "stale response").

### Flow F. Save a new quote

1. The user fills the form and presses Save. **`quote-form.ts:89`** `submit()`.
2. The form is valid, so line 106 sets `state = 'submitting'` (the button shows "Saving…").
3. line 109 `store.create({ author: trimmed, text: trimmed }).subscribe(...)`.
4. **`quotes.store.ts:85`** `create`: the session check, then
   `quotesService.createQuote(body).pipe(tap(...))`. It **returns** the Observable, and the form's
   `.subscribe` is what sends `POST /api/quotes`.
5. The API returns `200 { id: 57, author, text, ownerId }`.
6. `tap` (line 88) runs **first**, inside the store:
   - line 89: `byId.set(57, newQuote)`
   - line 90-92: the current page is 2 (not null), so `fetch(2)` reloads page 2 from the server
7. Then the form's `next` (`quote-form.ts:110`): shows "Quote #57 saved.", resets the form, emits
   `created(quote)`.
8. **`quote-list-page.ts:32`** `onCreated` navigates to `/quotes/57`.
9. The detail page calls `store.getQuote(57)`, which is **in `byId`** (step 6), so no GET.

**If the POST fails:** `tap` never runs, so the store doesn't change. The form's `error` handler shows
field errors (400) or "session expired" (401/403).

### Flow G. An error loading the list

1. `fetch(n)` → the API returns 400 (e.g. `MaxPageSize` set to 5) or is down (status 0).
2. Down: `retry.interceptor.ts` retries GETs, so you saw **3 attempts**.
3. `problemDetails.interceptor.ts` turns the error into an `ApiError` with a friendly `message`
   ("Size must be between 1 and 5." or "Can't reach the server…").
4. **`quotes.store.ts:128-129`**: state becomes
   `{ page, quotes: [], loading: false, error: "Could not load quotes. …" }`.
5. **`quote-list.html:14-15`** shows it in `role="alert"`, so a screen reader announces it.
6. Next time `loadPage(samePage)` is called, line 64's `!s.error` is false, so it **retries**. Errors
   are never cached.

### Flow H. Log out, then log in (the bug and the fix)

1. Click Log out. **`app.ts:17-20`** calls `auth.logout()`, so `token()` becomes `null`. Then it
   navigates to `/login`.
2. The store **still holds** page 1 and `byId`. Nothing has called it yet.
3. Log in again, and `token()` becomes `"tokenB"`. You're sent to `/quotes`, and `loadPage(1)` runs.
4. **`quotes.store.ts:104-113`** `dropCacheIfSessionChanged()`: `"tokenB"` ≠ `cachedFor` (`"tokenA"`),
   so it resets: `cachedFor = "tokenB"`, cancels any request, `byId.clear()`, `state = INITIAL`.
5. Back in `loadPage`, `s.page` is now `null`, so `fetch(1)` sends a fresh `GET`. That's check E1.

**Without the fix:** at step 5, `s.page === 1`, so it returned with **no request**, and the new user saw
the previous user's data. That was the bug.

### Flow I. Open `/quotes/7` directly (a cache miss)

1. The app reloads, so the token is gone. The guard sends you to `/login?returnUrl=/quotes/7`. Log in.
2. The detail page calls `store.getQuote(7)`. `byId` is empty (a fresh app), so line 77 sends
   `GET /api/quotes/7`, and `tap` puts the answer in `byId`.
3. If 404: `tap` doesn't run, so nothing is cached. `quote-detail.ts:56` shows "Quote not found".

---

## Part 5. The store, line by line (`quotes/quotes.store.ts`)

| Lines | Code | What it means and why |
|---|---|---|
| 1-6 | imports | `signal`, `computed`, `inject` from Angular. `Observable`, `Subscription`, `of`, `tap` from RxJS |
| 8 | `PAGE_SIZE = 10` | One constant shared by the request and `isLastPage`, so they can't drift apart. Exported for the tests |
| 10-15 | `interface QuotesState` | The **shape** of the list's state. `page: number \| null`: `null` means "nothing loaded" |
| 17 | `INITIAL` | The empty starting state. Used at start and after a session change |
| 31 | `@Injectable({ providedIn: 'root' })` | One store for the whole app. It outlives components, which is what makes Back free |
| 33-34 | `inject(QuotesService)`, `inject(AuthService)` | The store **uses** the service for HTTP and auth for the session check |
| 36 | `private readonly state = signal(INITIAL)` | **One private** signal. `private`: only the store writes it. One signal: updates are **atomic** (loading and quotes change together) |
| 39-42 | `page`, `quotes`, `loading`, `error` = `computed(...)` | **Public, read-only** views. `computed` has no `.set()`, so components can't write |
| 43-46 | `isEmpty` | Empty only if finished, with no error and 0 quotes. An error is not "empty" |
| 48 | `isLastPage` | The API gives no total count, so "fewer than 10" is the only clue |
| 52 | `byId = new Map<number, Quote>()` | The cache. Not a signal, because no template reads it, only `getQuote` does |
| 54 | `request?: Subscription` | The list request in flight, kept so it can be cancelled |
| 58 | `cachedFor: string \| null` | The token the cache belongs to (the fix) |
| 61-68 | `loadPage(page)` | Session check, then skip if this page is already loaded or loading with no error, else fetch |
| 71-78 | `getQuote(id)` | Session check, then from the cache with `of(...)`, or a GET plus `tap` to cache. 404s aren't cached |
| 85-96 | `create(body)` | Session check, then POST. On success: cache the quote and reload the current page. **Returns** the Observable so the form gets the result |
| 104-113 | `dropCacheIfSessionChanged()` | Token changed? Then remember the new one, cancel, clear the cache, reset the state |
| 115-132 | `fetch(page)` | Cancel the old request, set loading (and `page` at once), GET, then on success cache and set the state, on error set a friendly error |

**Line 119, word by word:** `this.state.update(s => ({ ...s, page, loading: true, error: null }))`
- `update` takes the current value `s` and returns the **new** value.
- `{ ...s, ... }`: copy all fields of `s` into a **new object**, then override `page`, `loading` and
  `error`.
- **Why a new object:** a signal compares old and new by reference (`===`). If you change the same
  object (`s.loading = true`), the reference is the same, so nothing updates on screen.
- **Why `quotes` stays:** the old cards stay in the state while loading. Our template shows "Loading…"
  instead of the cards anyway.

---

## Part 6. What's new compared with Task 1, and why

| New thing | File | Why |
|---|---|---|
| `QuotesStore` service | `quotes.store.ts` (new) | One place for the quotes feature's server data. It survives navigation and is shared by list, detail and form |
| One private `signal` + `computed` views | store, lines 36-48 | Atomic updates; components can't write |
| `byId` cache | store, line 52 | The detail page skips its GET when the list already has the quote |
| Cancel on a new page | store, line 118 | The latest page wins; no stale overwrite |
| Reload the page after create | store, lines 90-92 | The server decides where the new quote goes; no page of 11 |
| `cachedFor` session check | store, lines 56-58, 104-113 | **The fix:** data from one login never shows in the next |
| `QuoteList` reads the store | `quote-list.ts` | Was: its own `quotes`/`loading`/`error` signals plus `subscribe`. Now: points at the store, and an `effect` asks for the page |
| `QuoteDetail` uses `store.getQuote` | `quote-detail.ts:48` | One line changed: cache first |
| `QuoteForm` uses `store.create` | `quote-form.ts:109` | One line changed: the store refreshes the list |
| 13 store tests | `quotes.store.spec.ts` (new) | Proves loading, error, empty, cancel, cache, create, read-only, logout |

**What did NOT change, on purpose:**
- **The URL still owns the page number** (`?page=2`).
- **The filter box stays local** (`authorFilter` in `QuoteList`).
- **The form's own state stays in the form:** field values, "Saving…", field errors.
- **The detail's loading/not-found/error states stay in `QuoteDetail`.**
- Templates, routes, guard and interceptors are unchanged.

**The rule behind it:** *server data that several screens need goes in the store; UI state that one
component needs stays in that component.*

---

## Part 7. Design decisions you must be able to defend

**Q: Why one `state` signal instead of four (`quotes`, `loading`, …)?**
With four signals, `fetch` would call `loading.set(false)` and then `quotes.set(...)`. Between those two
lines, anything reading both would see "not loading, but old quotes". One signal changes everything in
one step, so there's never a half-updated state.

**Q: Why `computed` for the public signals and not `asReadonly()`?**
`asReadonly()` works for a whole signal (`AuthService` uses it for `token`). We need **parts** of one
object (`state().quotes`), and `computed` is how you derive a part. Either way there's no `.set()`.

**Q: Why is `byId` a plain `Map` and not a signal?**
No template reads it directly. Only `getQuote` looks inside, on demand. A signal is for values the
screen depends on. Making it one would add notifications nobody listens to.

**Q: Why `unsubscribe()` instead of `switchMap`?**
Both cancel the old request. `switchMap` needs a stream of page numbers (a `Subject`). `loadPage` is a
plain method call, so keeping the `Subscription` and cancelling it is simpler. `QuoteDetail` *does* use
`switchMap`, because its input is already a stream (`toObservable(quoteId)`). Knowing both is the good
answer.

**Q: Why does `create` reload the page instead of pushing the new quote into `quotes`?**
1. The API adds new quotes **at the end**, so the new quote belongs on the **last** page, not
   necessarily the current one.
2. Pushing would make 11 items on a 10-item page, and `isLastPage` would be wrong.
3. Asking the server is always correct. The cost is one GET.

**Q: Why does `create` return the Observable instead of subscribing itself?**
The **form** needs the outcome: success to show "saved", errors to show field messages. If the store
subscribed, the form would get nothing. The store adds its side effect with `tap`, and the caller
decides when to start.

**Q: Why `effect` + `untracked` in `QuoteList`?**
- `effect` because loading data is a **side action** (it starts a request), not a derived value. A
  `computed` must never have side effects.
- `untracked` because `loadPage` **reads** `this.state()` inside the store. Without `untracked`, the
  effect would also depend on the store's state, and re-run every time the state changes. In the worst
  case that's a loop of loads.

**Q: Why not use `effect` in the store to reset on logout (watch `token()`)?**
It would work too. We chose a check at the start of each method because:
- it's synchronous and easy to test, with no timing of when the effect runs
- it's in **one place** and catches all three paths: Log out, 401 and a new login
A good answer mentions both options.

**Q: Why is the store `root` and not in a component's `providers`?**
In a component's `providers`, each component instance would get **its own** store, destroyed with the
component. Back would lose the data again, and list, detail and form would each have a different store.
That's the main bug to look out for in a review.

**Q: Is the cache ever stale?**
Yes, that's a known limit. A quote cached in `byId` is shown until the session changes or the page
reloads. An edit from another tab isn't seen. It's acceptable here (quotes rarely change, and there's
no edit endpoint in the UI). Drill 4 in part 10 shows how to add an expiry if asked.

---

## Part 8. When I'd move to SignalStore or NgRx (say it in your own words)

```
Plain signal service (what we have)
   ↓ when 2–3 features repeat the same pattern (page/loading/error/cache/cancel)
@ngrx/signals SignalStore   (withState, withComputed, withMethods, withEntities)
   ↓ when many features change the SAME data, and you need to trace WHY state changed
NgRx Store                  (actions, reducers, effects, selectors, Redux DevTools)
```

**A 30-second answer:**
> "I start with signals and a service, because one feature with a few screens doesn't need more. I move
> to SignalStore when a second or third feature copies the same loading/error/cache code, because it
> gives me that structure without the boilerplate. I'd only go to full NgRx when several features update
> the same data and the team needs an action log and DevTools to debug, or optimistic updates with
> rollback. Moving too early costs boilerplate; moving too late costs copy-pasted, inconsistent state."

---

## Part 9. Interview questions with answers

Cover the answer and say yours out loud first.

1. **What is a signal?** A reactive value. You read it with `s()`; when it changes, everything that read
   it (templates, `computed`, `effect`) updates.
2. **signal vs computed vs effect?** A `signal` holds writable state. A `computed` is a read-only value
   derived from signals. An `effect` runs a side action when signals change.
3. **Why signals and not a plain property?** The app is zoneless, so Angular redraws when signals
   change. A plain property change isn't seen.
4. **What does `providedIn: 'root'` mean?** One instance for the whole app, created on the first
   `inject`.
5. **What is "state management"?** Deciding **where** data lives, **who** can change it, and **how**
   changes reach the screen.
6. **Server state vs UI state?** Server state is a copy of backend data (quotes) and goes in the store.
   UI state is about one screen (the filter text, "Saving…") and stays in the component.
7. **How do components change the store's data?** Only by calling methods (`loadPage`, `getQuote`,
   `create`). They can't `.set()`, because the public signals are `computed`.
8. **Why immutable updates?** Signals detect a change by reference. A new object means a change is seen.
   Mutating in place is invisible.
9. **What is a race condition here, and how did you fix it?** An old page's response arriving after a
   newer one and overwriting it. Fixed by `unsubscribe()` before each new fetch (the latest wins).
10. **How did you verify it?** Slow 3G plus fast clicks: the old request shows **(canceled)**. There's
    also a unit test where `req.cancelled` is true.
11. **How does the cache work?** Every quote from a page or a create goes into `byId` by `id`.
    `getQuote(id)` checks it first and returns `of(quote)`, otherwise it sends a GET.
12. **What's the bug you found?** The root store outlived the login: after logout and login, the old
    data showed with no request. Fixed with the `cachedFor` token check, plus a regression test.
13. **How did you find it?** By reading the diff and asking "when is this store ever emptied?" The
    browser checks had all passed, because none of them logged out.
14. **Why a regression test?** It fails without the fix, so nobody can break it again unnoticed.
15. **What breaks if the API wraps the list as `{ items, total }`?** `getQuotes` returns an object, not
    an array: `quotes.forEach` fails and the list breaks. You'd change `QuotesService` and the store's
    `next`. With `total` you could then compute `isLastPage` properly.
16. **What if `id` is renamed to `quoteId`?** `byId.set(q.id, …)` uses `undefined`: no cache hits, and
    links go to `/quotes/undefined`.
17. **What if POST returns 201 instead of 200?** Nothing changes. HttpClient treats any 2xx as success.
18. **What if the detail route moves to `/api/v2/quotes/{id}`?** Cached quotes still open, so the break
    is **hidden**; only uncached ones (a direct link) show "not found". That's a reason to also test the
    cache-miss path.
19. **How do you test the store?** `TestBed` with a fake backend (`provideHttpClientTesting`).
    `HttpTestingController.expectOne` asserts a request, and `expectNone` proves the cache.
    `flush(body)` plays the answer, and `req.cancelled` proves the cancel.
20. **When would you use NgRx?** See part 8.
21. **What does the `effect` in `QuoteList` do?** When the `page` input changes, it asks the store for
    that page. `untracked` prevents re-runs on store changes.
22. **Why keep the page number in the URL and not in the store?** The URL survives refresh, Back and
    shared links. The store holds **data for** a page, and the URL says **which** page.
23. **What happens on refresh?** Everything in memory is gone: the token and the store. The guard sends
    you to login with a `returnUrl`, and after login the store loads fresh.
24. **What's the difference between `QuotesService` and `QuotesStore`?** The service only does HTTP and
    remembers nothing ("the phone"). The store decides when to call and what to keep ("the memory").
25. **Limits of your store?**
    - The cache can go stale (no expiry).
    - Changes from another tab aren't seen.
    - There's only one list page in memory: going back two pages fetches again.
    - With no total count, `isLastPage` guesses: a last page of exactly 10 shows an empty page after
      Next.

---

## Part 10. "Make this change": practice drills with solutions

Try each one yourself first. The pattern is always: **state change → computed/method in the store →
the component calls it → a test.**

### Drill 1. Add a "Refresh" button that reloads the current page

The store has `loadPage`, but it **skips** a page it already has. Add a method that forces it:

```ts
// quotes.store.ts
refresh(): void {
  this.dropCacheIfSessionChanged();
  const page = this.state().page;
  if (page !== null) {
    this.fetch(page);
  }
}
```
```html
<!-- quote-list.html, inside .pager -->
<button type="button" (click)="refresh()" [disabled]="loading()">Refresh</button>
```
```ts
// quote-list.ts
refresh(): void { this.store.refresh(); }
```
Test: load page 1, call `refresh()`, and `expectOne(page 1)` again.

### Drill 2. Show "Total on this page: N" from the store

```ts
// quotes.store.ts
readonly count = computed(() => this.state().quotes.length);
```
Use it in the template as `{{ store.count() }}`, or expose it in `QuoteList` like `quotes`.
**Explain:** a `computed`, because it's derived, and it updates by itself.

### Drill 3. Delete a quote (the API has `DELETE /api/quotes/{id}`: owner only, 403 if not owner, 404 if missing)

```ts
// quotes.service.ts
deleteQuote(id: number): Observable<void> {
  return this.http.delete<void>(`/api/quotes/${id}`);
}
```
```ts
// quotes.store.ts
remove(id: number): Observable<void> {
  this.dropCacheIfSessionChanged();
  return this.quotesService.deleteQuote(id).pipe(
    tap(() => {
      this.byId.delete(id);                  // forget it
      const page = this.state().page;
      if (page !== null) this.fetch(page);   // reload: the server re-flows the pages
    }),
  );
}
```
In the detail page, a Delete button calls `store.remove(id).subscribe({ next: () => router.navigate(['/quotes']), error: … })`.

**Explain:**
- **Why reload instead of filtering the item out:** after a delete, quote #11 moves up into page 1,
  and only the server knows that.
- **403 means you're not the owner.** Show "You can only delete your own quotes."

**Optimistic version** (if they ask):
1. Remove the quote from `state().quotes` immediately.
2. On error, put the old state back.

It's faster for the user, but you need a rollback. That's the point where NgRx-style patterns start to
pay off.

### Drill 4. Make the cached detail expire after 60 seconds

```ts
private readonly byId = new Map<number, { quote: Quote; at: number }>();
private static readonly MAX_AGE_MS = 60_000;

getQuote(id: number): Observable<Quote> {
  this.dropCacheIfSessionChanged();
  const hit = this.byId.get(id);
  if (hit && Date.now() - hit.at < QuotesStore.MAX_AGE_MS) {
    return of(hit.quote);
  }
  return this.quotesService.getQuote(id).pipe(
    tap(quote => this.byId.set(quote.id, { quote, at: Date.now() })),
  );
}
```
Update the two other `byId.set` calls to store `{ quote, at: Date.now() }`.
Test it with `vi.useFakeTimers()` and `vi.advanceTimersByTime(61_000)`, then `expectOne`.

### Drill 5. Remember more than one page (so going back two pages is free)

Keep a `Map<number, Quote[]>` of pages. `loadPage(p)` sets the state from the map if it's there,
otherwise it fetches. After `create`, **clear the whole page map**, because any page may have shifted.
**Explain the trade-off:** more memory and more ways to go stale, in exchange for fewer requests.

### Drill 6. Change the page size to 20

Change one constant: `PAGE_SIZE = 20` (line 8). `fetch` and `isLastPage` both use it.
**Check:** the API's `Paging:MaxPageSize` must be ≥ 20, otherwise every load gets a 400 (that's how you
tested A4).

### Drill 7. Reset on logout using an `effect` instead (the alternative design)

```ts
constructor() {
  effect(() => {
    const token = this.auth.token();          // tracked: re-runs when the token changes
    untracked(() => {
      if (token !== this.cachedFor) {
        this.cachedFor = token;
        this.request?.unsubscribe();
        this.byId.clear();
        this.state.set(INITIAL);
      }
    });
  });
}
```
**Explain:**
- It's more "reactive": it resets even if no method is called.
- But effects run **asynchronously** (during change detection), so tests need
  `TestBed.tick()`/`flushEffects`.
- That's why we chose the synchronous check.

### Drill 8. Convert to `@ngrx/signals` SignalStore (just know the shape)

```ts
export const QuotesStore = signalStore(
  { providedIn: 'root' },
  withState<QuotesState>(INITIAL),
  withComputed(({ quotes }) => ({
    isLastPage: computed(() => quotes().length < PAGE_SIZE),
  })),
  withMethods((store, service = inject(QuotesService)) => ({
    loadPage(page: number) { /* patchState(store, { page, loading: true }) … */ },
  })),
);
```
`patchState` replaces our `state.update(s => ({ ...s, … }))`. Components still use `store.quotes()`.
**Explain:** the same ideas, with less hand-written code, once several features need it.

### Drill 9. Show a "Loading…" spinner only after 300 ms (avoid flicker)

This is a UI concern, so it stays in the component, not the store:
```ts
// quote-list.ts
readonly showSpinner = signal(false);
constructor() {
  effect(onCleanup => {
    if (!this.loading()) { this.showSpinner.set(false); return; }
    const t = setTimeout(() => this.showSpinner.set(true), 300);
    onCleanup(() => clearTimeout(t));
  });
}
```

---

## Part 11. Known limits (say these before the interviewer finds them)

1. **The cache never expires** until the session changes or the page reloads (Drill 4 fixes it).
2. **Another tab's changes aren't seen.** Check E2.
3. **Only one page is kept in memory**, so going back two pages refetches (Drill 5).
4. **`isLastPage` guesses**, because the API has no total count. A last page of exactly 10 items lets you
   click Next once onto an empty page.
5. **A refresh logs you out**, because the token is in memory only (a Day 14 decision, not the store's).
6. **The 401 path isn't driven by the store.** The form detects 401 and calls `logout()`; the store
   notices on its next call through the token check.
7. **A stale comment:** `quote-form.ts:11` says "Must match CreateQuoteRequestValidator in
   day-5/piece6", but this app talks to `day-12/piece2`. The limits are the same, but a careful reviewer
   would ask for the comment to be updated.

---

## Part 12. A 60-second self-test

Can you, without looking:
- [ ] Draw the store box diagram (part 1)?
- [ ] Say what happens, request by request, for: first load, Next, click a quote, Back, save, logout →
      login?
- [ ] Explain why there's one private signal, why the views are `computed`, why `byId` is a `Map`, and
      why the store is `root`?
- [ ] Explain `effect` + `untracked` in `QuoteList`?
- [ ] Tell the bug story in 3 sentences: what, how you found it, and the fix plus test?
- [ ] Give the NgRx threshold in your own words?
- [ ] Write Drill 1 (Refresh) and Drill 3 (Delete) from memory?

If all are ticked, you're ready.
