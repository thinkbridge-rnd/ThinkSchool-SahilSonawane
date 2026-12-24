# Day 16 Task 1: Routing, lazy loading, guards

## 1. My brief to the agent

```markdown
# Brief: Lazy-loaded routes, a functional auth guard, a route param and a View Transition

## Context
- App: day-16/routing-lazingloads-gaurds/quotes-ui, a copy of Day 15. Angular 21.2, standalone, zoneless,
  signals, Vitest + jsdom via ng test.
- Today it is ONE screen with no router: App shows LoginForm when logged out, and when logged in shows both
  create forms, QuoteList and a QuoteDetail panel driven by a selectedId signal.
- Keep: AuthService (token in memory only), the interceptors (auth → problemDetails → retry), ApiError,
  QuotesService, QuoteDetail (it already handles loading / 404 / error / retry), both forms, LoginForm.
- Keep it small. No resolvers, no canMatch, no child routes, no new libraries.

## Backend: my Week-1 API, day-12/piece2/QuotesApi on http://localhost:5115 (proxied as /api)
- GET /api/quotes?page=N&size=N → 200 [{ id, author, text, ownerId }]. Anonymous.
- GET /api/quotes/{id:int} → 200 { id, author, text, ownerId }, or 404 with an EMPTY body. Anonymous.
  The route constraint is {id:int}: a C# int, so 1 to 2147483647 for a real quote. Anything that isn't
  an int (abc, 1.5, 99999999999) never reaches the handler and gets a plain 404.
- POST /api/quotes → needs the can-edit-quotes policy (Bearer token).
- POST /api/auth/login → { access_token, refresh_token, expires_in }.
- The route param is the quote's `id` field (number). There is no slug.

## Routes (app.routes.ts) — EVERY page via loadComponent, none imported statically anywhere
| Path | Page | Guard |
|---|---|---|
| '' | redirectTo 'quotes' (pathMatch full) | – |
| 'login' | LoginPage (wraps LoginForm) | none |
| 'quotes' | QuoteListPage (both forms + QuoteList) | authGuard |
| 'quotes/:id' | QuoteDetailPage | authGuard |
| '**' | NotFound | none |
Give each route a `title`.

## app.config.ts
provideRouter(routes, withComponentInputBinding(), withViewTransitions()). Keep the HTTP providers as they are.

## App shell
app.html = the header (h1 "Quotes" + Log out button when logged in) + <router-outlet />.
App imports only RouterOutlet (and RouterLink if needed). If App or any other file imports a page class
statically, the page is pulled back into the main bundle and lazy loading silently stops working.
Log out → auth.logout() then navigate to /login.

## Functional guard (auth/auth.guard.ts)
- CanActivateFn using inject(AuthService), inject(Router).
- Logged in → true. Logged out → return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } }).
- Return a UrlTree; do NOT call router.navigate() inside the guard.

## LoginPage
- Inputs bound from query params: returnUrl, expired.
- After LoginForm emits loggedIn → navigateByUrl(returnUrl) if it starts with '/' (and not '//'), else '/quotes'.
- expired present → show "Your session expired. Please log in again." (role="status").

## QuoteListPage
- Both forms + QuoteList. QuoteList's cards become links: [routerLink]="['/quotes', q.id]" (real <a>, so
  middle-click / open in new tab work). Remove the selectedId model.
- created(quote) → navigate to /quotes/{quote.id}.
- sessionExpired → navigate to /login?expired=1&returnUrl=/quotes (the form already calls auth.logout()).

## QuoteDetailPage (the route param)
- `id = input.required<string>()` bound from :id. Route params are ALWAYS strings.
- Parse it: digits only, 1 ≤ n ≤ 2147483647 (C# int max, matches the API's {id:int}). Export the parser as a
  pure function.
- Valid → reuse <app-quote-detail [quoteId]="n" />. Invalid → "Invalid quote id" message and NO request.
- "← Back to quotes" link to /quotes.

## View Transition
- withViewTransitions() gives the cross-fade.
- Shared element: the list card and the detail card get the same CSS view-transition-name, `quote-<id>`.
  Every name must be UNIQUE on the page (a duplicate name makes the browser skip the transition and log an error).
- Respect prefers-reduced-motion (turn the view-transition animations off).

## Tests (Vitest)
- Guard: logged in → true; logged out → UrlTree to /login with returnUrl = the attempted URL.
- Router (RouterTestingHarness with the real routes):
  logged out /quotes → /login?returnUrl=/quotes, no GET /api/quotes;
  logged out /quotes/5 → returnUrl=/quotes/5, no GET /api/quotes/5;
  logged in /quotes → list renders (no duplicate element IDs);
  logged in /quotes/5 → GET /api/quotes/5 and the quote shows;
  /quotes/abc → "Invalid quote id", no request; /nope → "Page not found";
  login from /login?returnUrl=/quotes/5 → lands on /quotes/5.
- Parser: '5' → 5; '0', '-1', 'abc', '1.5', '5abc', '', '2147483648' → null.
- Update the existing specs that depended on the old one-screen App.

## Output
- Every new/changed file in full, and a list of any assumption you made that this brief doesn't state.
```

## 2. The agent's output (first version, before the fix)

### Route config: `src/app/app.routes.ts`

```ts
import { Routes } from '@angular/router';
import { authGuard } from './auth/auth.guard';

// Every page is lazy: loadComponent + a dynamic import() makes the build put the
// page in its own chunk, downloaded the first time the route is visited.
// Never import a page class statically anywhere else, or it is pulled back into
// the main bundle and the chunk disappears.
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'quotes' },
  {
    path: 'login',
    title: 'Log in · Quotes',
    loadComponent: () => import('./auth/login-page/login-page').then(m => m.LoginPage),
  },
  {
    path: 'quotes',
    title: 'Quotes',
    canActivate: [authGuard],
    loadComponent: () => import('./quotes/quote-list-page/quote-list-page').then(m => m.QuoteListPage),
  },
  {
    // :id is the quote's `id` field from GET /api/quotes (a C# int in the API).
    path: 'quotes/:id',
    title: 'Quote · Quotes',
    canActivate: [authGuard],
    loadComponent: () => import('./quotes/quote-detail-page/quote-detail-page').then(m => m.QuoteDetailPage),
  },
  {
    path: '**',
    title: 'Page not found · Quotes',
    loadComponent: () => import('./not-found/not-found').then(m => m.NotFound),
  },
];
```

`app.config.ts`:
```ts
provideRouter(routes, withComponentInputBinding(), withViewTransitions()),
```

`App` imports only `RouterOutlet`; `app.html` is the header + `<router-outlet />`.

### Guard: `src/app/auth/auth.guard.ts`

```ts
// Hides the quote screens from logged-out users. This is UX, not security:
// GET /api/quotes and GET /api/quotes/{id} are anonymous in the API, and the API
// itself protects POST /api/quotes (can-edit-quotes).
//
// Returns a UrlTree instead of calling router.navigate(): the router then
// cancels this navigation and redirects in one step.
export const authGuard: CanActivateFn = (_route, state) => {
  if (inject(AuthService).isLoggedIn()) {
    return true;
  }
  return inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};
```

`LoginPage` reads `returnUrl` (bound from the query string) and, after login, calls
`router.navigateByUrl(safeReturnUrl(returnUrl))`: only a path starting with `/` (not `//`), otherwise `/quotes`.

### Detail route: `src/app/quotes/quote-detail-page/quote-detail-page.ts`

```ts
// The API's GET /api/quotes/{id:int}: a C# int, so a real quote id is 1..2147483647.
const MAX_QUOTE_ID = 2_147_483_647;

/** "5" → 5. Anything that isn't a whole number in 1..int.MaxValue → null. */
export function parseQuoteId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const id = Number(raw);
  return id >= 1 && id <= MAX_QUOTE_ID ? id : null;
}

@Component({
  selector: 'app-quote-detail-page',
  imports: [RouterLink, QuoteDetail],
  template: `
    <main class="page">
      <a routerLink="/quotes" class="back">← Back to quotes</a>

      @if (quoteId(); as quoteId) {
        <app-quote-detail [quoteId]="quoteId" />
      } @else {
        <div class="invalid" role="alert">
          <h2>Invalid quote id</h2>
          <p>"{{ id() }}" is not a quote id. Quote ids are whole numbers, starting at 1.</p>
        </div>
      }
    </main>
  `,
})
export class QuoteDetailPage {
  /** The :id route param, bound by withComponentInputBinding(). Always a string. */
  readonly id = input.required<string>();

  readonly quoteId = computed(() => parseQuoteId(this.id()));
}
```

The existing `QuoteDetail` (loading / 404 "Quote not found" / error + retry) is reused unchanged, except that
its card now has `[style.view-transition-name]="'quote-' + quoteId()"`.

### View Transition

- `withViewTransitions()` runs each navigation inside `document.startViewTransition()`.
- The list card (`<a class="card" [routerLink]="['/quotes', q.id]" [style.view-transition-name]="'quote-' + q.id">`)
  and the detail card share the name `quote-<id>`, unique per quote, so the browser morphs one into the other.
- `styles.css` turns the animations off under `prefers-reduced-motion: reduce`.

### The list page, as first written (this is where the bug was)

```ts
// quote-list.ts: the page number was local state inside the list component
readonly page = signal(1);

constructor() {
  this.load();
}

next(): void {
  this.page.update(p => p + 1);
  this.load();   // GET /api/quotes?page={page}&size=10
}
```

### Tests

- `auth.guard.spec.ts` (2 tests): logged in → `true`; logged out → `UrlTree` to `/login`, `returnUrl=/quotes/5`.
- `quote-detail-page.spec.ts` (9 tests): `parseQuoteId` accepts `1`, `5`, `2147483647`; rejects `0`, `-1`, `abc`,
  `1.5`, `5abc`, `''`, `' 5'`, `2147483648`.
- `app.spec.ts` (10 tests, the real routes through `RouterTestingHarness`):
  - logged out, `/quotes` and `/quotes/5` → `/login` with `returnUrl`, no API request
  - logged in, `/quotes` → the form and the list (the card's `href` is `/quotes/5`)
  - `/quotes/5` → `GET /api/quotes/5`
  - `/quotes/abc`, `/quotes/0`, `/quotes/1.5` → "Invalid quote id", no request
  - `/nope` → "Page not found"
  - logging in from `/login?returnUrl=/quotes/5` lands on `/quotes/5`

**Result:** 73 tests pass. `npm run build` lists `quote-list-page`, `quote-detail-page`, `login-page` and `not-found`
under "Lazy chunk files".

**Assumptions the agent made that the brief didn't state:**
- The list's current page can stay a signal inside `QuoteList`. **Wrong**: see [agent-fix-output.md](agent-fix-output.md).
- "← Back to quotes" goes to `/quotes` with no page number.
