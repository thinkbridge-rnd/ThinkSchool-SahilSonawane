# Day 16 Task 2: State management, signals first — Learning Notes

## 1. What I did, in one minute

- Copied the Day 16 Task 1 app (routing, guard, lazy pages) to `day-16/state-management-signals`.
- Wrote a brief naming my real API (`GET /api/quotes?page=N&size=N`, `GET /api/quotes/{id:int}`, `POST /api/quotes`).
- The agent built `QuotesStore`: one signal-based service that owns the quotes feature's server state.
- `QuoteList`, `QuoteDetail` and `QuoteForm` now read from it and call its methods.
- Verified loading, error, empty and concurrent loads in the browser; 74 tests pass.
- Caught one wrong assumption by reading the code: the cache survived Log out → Log in. Had it fixed.
- Wrote my own rule for when to move to SignalStore or NgRx.

## 2. The problem a store solves

Before, each component kept its own data:
- The router destroys `QuoteList` when I open a quote → its signals are gone → Back sends `GET /api/quotes` again.
- `QuoteDetail` sent `GET /api/quotes/{id}` even though the list had just shown that quote.
- `QuoteForm` saved a quote and nobody else knew.

A service with `providedIn: 'root'` has ONE instance for the whole app and outlives components. Put the
data there, and every component sees the same thing.

## 3. Anatomy of a signal store

```ts
@Injectable({ providedIn: 'root' })
export class QuotesStore {
  private readonly state = signal<QuotesState>(INITIAL);     // 1. private, writable, ONE signal

  readonly quotes = computed(() => this.state().quotes);     // 2. public, read-only views
  readonly isLastPage = computed(() => this.state().quotes.length < PAGE_SIZE);

  loadPage(page: number) { ... }                             // 3. methods = the only way to change state
}
```

| Rule | Why |
|---|---|
| State private, views `computed()` | `computed` has no `.set()`, so components can read but not write |
| ONE state signal, not four | `state.set({ page, quotes, loading: false, error: null })` changes everything at once; no moment where `loading` is false but `quotes` is old |
| Immutable updates | `update(s => ({ ...s, loading: true }))`. `push` keeps the same array reference, so the signal does not notify |
| `computed` for derived values | `isEmpty`, `isLastPage`. Not `effect()` copying one signal into another |
| `providedIn: 'root'` | One instance. Adding it to a component's `providers` would give each page its own copy and share nothing |

## 4. Server state vs UI state

| Server state → store | UI state → stays in the component |
|---|---|
| The loaded quotes, loading, error | The author filter (only `QuoteList` uses it) |
| The cache of quotes by `id` | Form values, submitting, field errors |
| | The detail's loading / not-found / error state machine |
| | The page **number**: lives in the URL (Task 1), the store only loads it |

Rule of thumb: if only one component needs it and losing it on navigation is fine, it is UI state.

## 5. Concurrent updates

- **Fast Back/Forward:** page 3 → 2 → 1 quickly. If the page-2 answer arrives late, it must not overwrite page 1.
  The store keeps the current `Subscription` and calls `unsubscribe()` before a new request. HttpClient aborts
  the old request: the Network tab shows it as **(canceled)**.
- **Save while the list is loading:** `create` calls `fetch(page)`, which also cancels whatever was in flight, so
  the newest list request wins.
- The Next/Previous buttons are disabled while loading, so to test races in the browser use Back/Forward with Slow 3G.

## 6. Caching decisions (and their limits)

- `loadPage(page)` returns early if that page is loaded or loading and has no error. After an error it fetches again.
- Only the **current** page is kept. Another page → a new GET.
- `byId` is filled from every page and every create. Opening a quote from the list → no detail GET.
- `create` reloads the loaded page instead of pushing the new quote in. My API adds new quotes at the end, so
  pushing into page 1 would show a quote that isn't on page 1, and make a page of 11.
- Accepted limits: a cached quote isn't refreshed during the session; another tab's changes show only when
  that page loads again.

## 7. The bug I caught and made the agent fix

**The cache outlived the login session.**
- `providedIn: 'root'` = lives as long as the **app**. Nothing emptied it; `logout()` only cleared the token.
- After Log out → Log in: no `GET /api/quotes?page=1&size=10`, the old session's list was shown, and old
  quotes came from `byId` with no `GET /api/quotes/{id}`.
- Fix: the store remembers the token its cache was filled under (`cachedFor`). Every method first checks
  `auth.token()`; if it changed, it cancels the request in flight, clears `byId` and resets the state.
- Why one check instead of `reset()` in the Log out button: sessions end in three places (Log out, 401 in the
  form, a new login). One check in the store covers all of them.
- How I found it: reading the diff and asking "when is this ever emptied?". All my browser checks had passed.
  The regression test logs in, out and in again and expects the GET.

**Lesson:** a root singleton's lifetime is the app's, not the user's. Anything cached per user needs an
explicit end.

## 8. Things that looked like bugs but weren't

- After racing Back to page 1, the URL showed `/quotes` with no `?page=1`. That history entry was the first
  visit; `parsePage(undefined)` = 1, so URL and page match.
- Going from page 2 back to page 1 with Previous sends a GET: only the current page is cached. By design.

## 9. Verification I did

| Check | Result |
|---|---|
| Loading (Slow 3G) | "Loading quotes…" |
| Loaded | 200, `{ id, author, text, ownerId }` |
| Empty / last page | Page 6, "2 of 2", Next disabled |
| Real 400 (`MaxPageSize` 5) | "Could not load quotes. Size must be between 1 and 5." |
| API down | 3 attempts, "Can't reach the server…" |
| Back from a quote | No new request |
| Detail from the store | No `GET /api/quotes/{id}` |
| Concurrent Back/Back | `page=2` canceled, page 1 shown |
| Save while loading | Worked |
| Log out → log in (after fix) | One new `GET /api/quotes?page=1&size=10` |
| Tests | 74 passed |

## 10. Signal service vs SignalStore vs NgRx

| | Signal service (today) | `@ngrx/signals` SignalStore | NgRx Store |
|---|---|---|---|
| What | A class with signals, computed, methods | The same idea with building blocks: `withState`, `withComputed`, `withMethods`, `withEntities` | Actions → reducers → state; effects for side effects |
| Boilerplate | Lowest | Low | Highest |
| DevTools / action log | No | Optional | Yes, time travel |
| Fits | One feature | Several features with the same pattern | Many features changing shared data, big teams |

**My rule:** signals + a service until I write the same store a second time → SignalStore. NgRx Store only
when several features change the same data and I need to trace why it changed.

## 11. The Angular MCP server

- The Angular CLI ships an MCP server (`ng mcp`). An agent connected to it can call tools for official Angular
  best practices, docs search and examples, instead of guessing from old training data.
- Setup is one config entry that runs `npx -y @angular/cli mcp`. Useful when directing an agent on new APIs
  (signals, zoneless, control flow) where old patterns (NgModules, BehaviorSubject stores) are common.

## 12. What breaks if the API contract changes

| Change | Effect |
|---|---|
| List becomes `{ items, total }` | The store expects an array: the list breaks |
| `id` renamed | `byId` misses every time, links go to `/quotes/undefined` |
| `MaxPageSize` < 10 | Every load → 400 |
| POST stops returning the body | `create` can't cache the new quote |
| Detail route moves | Only uncached quotes break, which hides the problem |

## 13. Interview questions to practise

1. Why expose `computed()` instead of the writable signal? (Components can't `.set()` it.)
2. Why one state signal instead of four? (Atomic updates, no half-updated state.)
3. Why `update(s => ({ ...s }))` and not `push`? (Same reference = no notification.)
4. What does `providedIn: 'root'` mean for the store's lifetime? What went wrong because of it?
5. How does the store stop a late response from overwriting a newer page?
6. Why does `create` reload the page instead of adding the quote to the list?
7. What belongs in a store and what stays in a component?
8. When would you move to SignalStore? To NgRx Store?
9. Why not use `effect()` inside the store to derive values?
10. What is the Angular MCP server for?

## 14. One-line summary

One root signal store owns the quotes' server state (read-only `computed`s, methods, latest-request-wins,
cache by `id`), components keep only UI state, and the cache now ends with the login session.
