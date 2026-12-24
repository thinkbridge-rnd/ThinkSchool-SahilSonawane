# Day 16 Task 2: The bug I caught and made the agent fix

## The bug: the store's cache outlived the login session

**How I found it:** reading the store's code like a junior's PR, after my browser checks had all passed.
`QuotesStore` is `@Injectable({ providedIn: 'root' })`, so it lives as long as the app. I asked: when is it
ever emptied? Nowhere. `AuthService.logout()` only sets the token to `null`.

**What goes wrong (against my real API):**
1. Log in, open `/quotes`. The store loads `GET /api/quotes?page=1&size=10` and remembers every quote by `id`
   (with its `ownerId`).
2. Click **Log out**, then log in again in the same tab (or log in as a different user).
3. `/quotes` sends **no** `GET /api/quotes?page=1&size=10`: `loadPage(1)` sees `page === 1` and no error,
   and returns. The list is the **previous session's** data.
4. Opening a quote sends **no** `GET /api/quotes/{id}`: `byId` still has it from the old session.

**The wrong assumption:** the agent treated "lives as long as the app" as if it meant "lives as long as the
login". Server data fetched with one user's token belongs to that session only. The brief never said when
the store should be emptied, and no test logged out.

## My request to the agent

> The store is providedIn root and never cleared. After Log out → Log in, /quotes shows the old session's
> page with no GET /api/quotes?page=1&size=10, and the detail comes from the old byId cache with no
> GET /api/quotes/{id}. Empty the store whenever the session changes: Log out, a 401 (the form's
> session-expired path), or a new login. Cover all of them in one place, not one call per logout button.
> Cancel any request still in flight. Add a regression test that logs out and back in.

## The fix (`quotes-ui/src/app/quotes/quotes.store.ts`)

The store remembers the token its cache was filled under and checks it at the start of every method.

```diff
+import { AuthService } from '../auth/auth.service';
 ...
   private readonly quotesService = inject(QuotesService);
+  private readonly auth = inject(AuthService);
 ...
+  // The token the cache was filled under. The store lives as long as the app,
+  // but its data belongs to ONE login session.
+  private cachedFor: string | null = null;

   loadPage(page: number): void {
+    this.dropCacheIfSessionChanged();
     ...
   getQuote(id: number): Observable<Quote> {
+    this.dropCacheIfSessionChanged();
     ...
   create(body: CreateQuoteRequest): Observable<Quote> {
+    this.dropCacheIfSessionChanged();
     ...
+  private dropCacheIfSessionChanged(): void {
+    const token = this.auth.token();
+    if (token === this.cachedFor) {
+      return;
+    }
+    this.cachedFor = token;
+    this.request?.unsubscribe();   // nothing from the old session may land later
+    this.byId.clear();
+    this.state.set(INITIAL);
+  }
```

**Why this shape, not `store.reset()` in the Log out button:** there are three ways a session ends or
changes: the Log out button in the shell, the quote form's 401 → `auth.logout()`, and a new login. A reset
call in each place is easy to forget in the next one. Every token change goes through `AuthService.token()`,
so checking it in the store covers all of them in one place.

**Trade-off I accept:** if a refresh-token flow is added later, the token changes on every refresh and the
cache would be dropped then too. That is only extra requests, never wrong data.

## Regression test (`quotes.store.spec.ts`)

```ts
it('logout → login drops the cache: the list and the detail are fetched again', () => {
  logIn('token-A');
  store.loadPage(1);
  http.expectOne(isPage(1)).flush(fullPage(1));

  auth.logout();
  logIn('token-B');

  store.loadPage(1);
  expect(store.loading()).toBe(true);           // not the old session's quotes
  http.expectOne(isPage(1)).flush(fullPage(1));

  auth.logout();
  logIn('token-C');
  store.getQuote(5).subscribe();
  http.expectOne('/api/quotes/5').flush(quote(5));
});
```

Without the fix, `http.expectOne(isPage(1))` after the second login fails: no request is sent.

## Re-check

- `npm test`: **74 passed** (73 + 1).
- Browser: load page 1 → Log out → log in → **one** `GET /api/quotes?page=1&size=10` in the Network tab,
  and the list loads fresh.
