# Day 16 Task 2: State management, signals first

## 1. My brief to the agent

```markdown
# Brief: Move the quotes feature's state into one signal-based store

## Context
- App: day-16/state-management-signals/quotes-ui, a copy of Day 16 Task 1. Angular 21.2, standalone,
  zoneless, signals, Vitest + jsdom via ng test. Routed: /login, /quotes (list + create form), /quotes/:id.
- Today every component keeps its own server data:
  - QuoteList holds quotes / loading / error as local signals. The router destroys it when I open a quote,
    so Back sends GET /api/quotes again and starts from an empty list.
  - QuoteDetail always calls GET /api/quotes/{id}, even when the list I just clicked already had that quote.
  - QuoteForm posts the quote, but nothing else in the app learns about it.
- Goal: ONE service owns the feature's server state; components read it and call its methods.
- Signals only. No @ngrx/*, no new libraries, no RxJS Subjects/BehaviorSubjects for state.

## Backend: my Week-1 API, day-12/piece2/QuotesApi on http://localhost:5115 (proxied as /api)
- GET /api/quotes?page=N&size=N → 200 Quote[] where Quote = { id: number, author, text, ownerId }.
  A plain array: no total, no wrapper. page ≥ 1, size 1..Paging:MaxPageSize (100). A bad page/size
  → 400 ValidationProblemDetails, e.g. { title: "Invalid pagination parameters.",
  errors: { page: ["Page must be at least 1."], size: [] } }. The app uses size = 10.
- GET /api/quotes/{id:int} → 200 Quote, or 404 with an EMPTY body.
- POST /api/quotes { author, text } → 200 (not 201) with the saved Quote, including the new id.
  Needs a Bearer token with the quotes.write scope (can-edit-quotes); 401/403 otherwise.
- `id` is the only identifier. Errors already arrive as ApiError (problemDetailsInterceptor).

## The store: src/app/quotes/quotes.store.ts
- @Injectable({ providedIn: 'root' }), so there is exactly one instance. Do NOT add it to any
  component's `providers`.
- State in ONE private signal: { page: number | null, quotes: Quote[], loading: boolean, error: string | null }.
  One signal so every update is atomic (never "loading=false but quotes still old").
- Public, read-only: quotes, page, loading, error as computed(); plus isEmpty and isLastPage
  (quotes.length < 10). Components must not be able to call .set() on store state.
- Immutable updates only (state.update(s => ({ ...s, ... }))), never push/splice.
- Methods:
  - loadPage(page): GET /api/quotes?page=page&size=10.
    - If that page is already loaded (or loading) and not in error, do nothing: Back from a quote must
      not send a new GET.
    - Concurrent calls: the latest page wins. Cancel the previous request, so a late answer for page 2
      can never overwrite page 3.
    - Error → quotes [], error "Could not load quotes. <ApiError.message>".
  - getQuote(id): Observable<Quote>. Return the quote from the store if a loaded page or a create already
    has it (no request); otherwise GET /api/quotes/{id} and remember the result.
  - create(body): Observable<Quote>. POST, remember the new quote (so the detail page opens without a GET),
    and if a list page is loaded, reload it so the list is not stale. Do NOT push the new quote into
    the current page by hand: the server decides which page it lands on, and a page would show 11 items.
- No effect() inside the store. Derived values are computed().

## Keep as they are (not store state)
- The page NUMBER stays in the URL (/quotes?page=2, the Task 1 fix). QuoteList passes it to loadPage().
- authorFilter stays in QuoteList: it is UI state for one component.
- Form values, submitting state, field errors stay in QuoteForm.
- QuoteDetail keeps its loading / loaded / not-found / error state machine and its switchMap race
  handling; it only gets its data from store.getQuote() instead of QuotesService.

## Components
- QuoteList: read quotes/loading/error/isLastPage from the store; call store.loadPage(page) when the page
  input changes. Template text and markup unchanged.
- QuoteForm: call store.create() instead of QuotesService.createQuote(). Error handling unchanged.
- QuoteDetail: call store.getQuote(id).

## Tests (Vitest, HttpTestingController, same problemDetailsInterceptor as the app)
- quotes.store.spec.ts:
  - loadPage: loading while in flight, then quotes; one GET with page and size=10
  - error: the real 400 body above → error message, quotes []
  - empty: [] → isEmpty, isLastPage
  - concurrent: loadPage(2) then loadPage(3) → request 2 cancelled, page 3 shown
  - loadPage(same page) again → no new request
  - getQuote(id) for a quote from a loaded page → no request; unknown id → GET and then cached
  - create → POST, the new quote is cached, the loaded page is reloaded
  - store state is read-only (no .set on the public signals)
- Existing specs must still pass.

## Also give me
- A short rule, in plain words, for when this app should move from a signal service to
  @ngrx/signals SignalStore, and to classic NgRx Store. I will rewrite it in my own words.
- A list of any assumption you made that this brief does not state.
```

## 2. The agent's output

This is the code as the agent first wrote it, **before** the fix. The bug is marked with `⚠`.
The fixed version is in `quotes-ui/src/app/quotes/quotes.store.ts` and in `agent-fix-output.md`.

### 2.1 The store: `src/app/quotes/quotes.store.ts`

```ts
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, Subscription, of, tap } from 'rxjs';
import { ApiError } from '../core/api-error';
import { CreateQuoteRequest, Quote } from './quote';
import { QuotesService } from './quotes.service';

export const PAGE_SIZE = 10;

interface QuotesState {
  page: number | null; // the page this state is for; null = nothing loaded (or invalidated)
  quotes: Quote[];
  loading: boolean;
  error: string | null;
}

const INITIAL: QuotesState = { page: null, quotes: [], loading: false, error: null };

// ⚠ providedIn: 'root' = the store lives as long as the APP. Nothing ever empties it,
//   so its cache also outlives Log out → Log in (see agent-fix-output.md).
@Injectable({ providedIn: 'root' })
export class QuotesStore {
  private readonly quotesService = inject(QuotesService);

  private readonly state = signal<QuotesState>(INITIAL);

  // Read-only views. computed() has no .set(), so a component can't write state.
  readonly page = computed(() => this.state().page);
  readonly quotes = computed(() => this.state().quotes);
  readonly loading = computed(() => this.state().loading);
  readonly error = computed(() => this.state().error);
  readonly isEmpty = computed(() => {
    const s = this.state();
    return !s.loading && !s.error && s.quotes.length === 0;
  });
  // The API returns a plain array with no total, so "fewer than a full page" is the only signal.
  readonly isLastPage = computed(() => this.state().quotes.length < PAGE_SIZE);

  // Quotes seen in a page or a create, by id, so the detail page can skip its GET.
  private readonly byId = new Map<number, Quote>();

  private request?: Subscription;

  /** GET /api/quotes?page=N&size=10. Already loaded (or loading) and no error → no request. */
  loadPage(page: number): void {
    const s = this.state();
    if (s.page === page && !s.error) {
      return;                       // ⚠ also returns for the PREVIOUS session's page 1
    }
    this.fetch(page);
  }

  /** The quote from the store if we have it; otherwise GET /api/quotes/{id}. */
  getQuote(id: number): Observable<Quote> {
    const known = this.byId.get(id);  // ⚠ byId is never cleared on logout
    if (known) {
      return of(known);
    }
    return this.quotesService.getQuote(id).pipe(tap(quote => this.byId.set(quote.id, quote)));
  }

  /** POST /api/quotes. Remembers the new quote and reloads the loaded list page. */
  create(body: CreateQuoteRequest): Observable<Quote> {
    return this.quotesService.createQuote(body).pipe(
      tap(quote => {
        this.byId.set(quote.id, quote);
        const page = this.state().page;
        if (page !== null) {
          this.fetch(page);
        }
      }),
    );
  }

  private fetch(page: number): void {
    // Latest page wins: cancel the previous request, so a late page 2 can't overwrite page 3.
    this.request?.unsubscribe();
    this.state.update(s => ({ ...s, page, loading: true, error: null }));

    this.request = this.quotesService.getQuotes(page, PAGE_SIZE).subscribe({
      next: quotes => {
        quotes.forEach(q => this.byId.set(q.id, q));
        this.state.set({ page, quotes, loading: false, error: null });
      },
      error: (err: ApiError) => {
        this.state.set({ page, quotes: [], loading: false, error: `Could not load quotes. ${err.message}` });
      },
    });
  }
}
```

### 2.2 How the components use it

```ts
// quote-list.ts: server state read from the store, UI state (the filter) stays local
private readonly store = inject(QuotesStore);
readonly page = input(1);                       // still owned by the URL (/quotes?page=2)
readonly quotes = this.store.quotes;
readonly loading = this.store.loading;
readonly error = this.store.error;
readonly isLastPage = this.store.isLastPage;
readonly authorFilter = signal('');             // UI state, one component only
constructor() {
  effect(() => {
    const page = this.page();
    untracked(() => this.store.loadPage(page));  // the store skips it if it already has the page
  });
}

// quote-detail.ts: same state machine and switchMap race handling, new data source
return this.store.getQuote(id).pipe(/* map → loaded, catchError → not-found / error, startWith loading */);

// quote-form.ts: same validation and error handling, new save call
this.store.create({ author: author.trim(), text: text.trim() }).subscribe({ next, error });
```

### 2.3 Tests: `quotes.store.spec.ts` (12 tests at first, 13 after the fix)

- loadPage: loading, then the quotes from `GET /api/quotes?page=1&size=10`
- error: the real 400 body (`errors: { page: ["Page must be at least 1."], size: [] }`) → "Could not load quotes. Page must be at least 1."
- empty: `[]` → `isEmpty`, `isLastPage`
- concurrent: `loadPage(2)` then `loadPage(3)` → request 2 cancelled, page 3 wins, a late page 2 can't overwrite it
- the same page again → no request; the same page after an error → requested again
- getQuote: from a loaded page → no `GET /api/quotes/{id}`; an unknown id → fetched once, then remembered
- create: POST body is exactly `{ author, text }`, the new quote is remembered, the loaded page is reloaded (no page of 11)
- create with no page loaded → no list request; a failed create (400) changes nothing
- the public signals have no `set`/`update`
- *(added by the fix)* logout → login drops the cache

### 2.4 The agent's draft rule for when to adopt NgRx

> - **Signal service** while the state belongs to one feature, a few components read it, and changes come from
>   one or two places. That is this app.
> - **`@ngrx/signals` SignalStore** when a second or third feature (collections, authors) copies the same
>   pattern: page, loading, error, a cache by id, cancelling stale requests.
> - **NgRx Store** when several features change the same data and we need to trace why the state changed
>   (an action log, DevTools), or optimistic updates with rollback across features.

My own version of this rule is in the README ("When I'd move to SignalStore or NgRx").

### 2.5 Assumptions the agent listed

- Only the current list page is cached; going to another page fetches it.
- A cached quote is never refreshed while the session lasts (no edit/delete in this UI).
- Changes made in another tab or by another user appear only when that page is loaded again.
- The API returns new quotes at the end, so a new quote shows on the last page, not page 1.
- *(Missed, and caught in verification: when the cache should be emptied.)*
