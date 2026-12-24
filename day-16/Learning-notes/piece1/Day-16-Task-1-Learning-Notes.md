# Day 16 Task 1: Routing, lazy loading, guards — Learning Notes

## 1. What I did, in one minute

- Turned the one-screen quotes app (Day 15) into a **routed app**: `/login`, `/quotes`, `/quotes/:id` and a
  not-found page.
- Every page is **lazy-loaded** (`loadComponent`), and the build puts each one in its own chunk.
- A **functional guard** (`CanActivateFn`) sends logged-out users to `/login?returnUrl=…`.
- The **route param** `:id` is my API's `id` field (a C# `int`), checked before any request.
- A **View Transition** morphs the list card into the detail card.
- Backend: `day-12/piece2/QuotesApi` on `localhost:5115`.
- I directed the agent with a brief, verified it in DevTools, and caught one bug: **Back reset the list to page 1**.

## 2. The router in Angular 21 (standalone)

```ts
// app.config.ts
provideRouter(routes, withComponentInputBinding(), withViewTransitions())
```
- `routes` is a plain array of `{ path, loadComponent, canActivate, title }`.
- `<router-outlet />` in the shell is **where the current page is drawn**.
- `routerLink="/quotes/5"` changes the page **without reloading** the browser.
- Order matters: `''` redirect first, `'**'` (catch-all) **last**.
- `title` on a route sets the browser tab title, which also helps screen-reader users.

## 3. Lazy loading

```ts
{ path: 'quotes/:id', loadComponent: () => import('./quotes/quote-detail-page/quote-detail-page').then(m => m.QuoteDetailPage) }
```
- A dynamic `import()` tells the build to make a **separate file (chunk)**, downloaded the first time the
  route is visited.
- **The trap:** if any other file imports the page class normally, it's pulled back into the main bundle
  and the chunk disappears. There's no error; lazy loading just silently stops. That's why the `App` shell
  imports only `RouterOutlet`.
- **Two proofs, not the agent's word:**
  1. `npm run build` → the "Lazy chunk files" section names each page.
  2. The DevTools Network tab (JS filter) → a new `chunk-….js` appears **only when I click a quote**.
- Unnamed lazy chunks are **shared code** used by more than one lazy page (for example Reactive Forms, used by
  both the login page and the quote form).

## 4. Functional guard

```ts
export const authGuard: CanActivateFn = (_route, state) => {
  if (inject(AuthService).isLoggedIn()) return true;
  return inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};
```
- It's a **plain function** with `inject()`, not a class (the old `CanActivate` interface).
- Return `true` → the route opens. Return a **`UrlTree`** → a redirect.
- Use `createUrlTree`, **not** `router.navigate()`, inside a guard. With a `UrlTree` the router cancels the
  current navigation and redirects in one step; `navigate()` would start a second navigation.
- `returnUrl`: after login, go back to where the user wanted to be. Only accept paths starting with `/`
  (not `//`), so a crafted link can't send the user to some odd place.
- **A guard is UX, not security.** My `GET /api/quotes` endpoints are anonymous, and anyone can call them
  directly. Real protection is in the API (`can-edit-quotes` on POST).

## 5. Route params → inputs

- `withComponentInputBinding()` puts route params **and query params** straight into component `input()`s
  with the same name: `:id` → `id`, `?returnUrl=` → `returnUrl`, `?page=` → `page`.
- **Route params are always strings.** `/quotes/5` gives `"5"`, and `/quotes/abc` gives `"abc"`.
- So I parse and validate before calling the API:
  ```ts
  export function parseQuoteId(raw: string): number | null {
    if (!/^\d+$/.test(raw)) return null;
    const id = Number(raw);
    return id >= 1 && id <= 2_147_483_647 ? id : null;   // C# int, like the API's {id:int}
  }
  ```
- An invalid id → "Invalid quote id", with **no request**. A real but missing id (`999999`) → the API's
  404 → "Quote not found". Those are two different messages for two different problems.

## 6. View Transitions

- `withViewTransitions()` wraps each navigation in `document.startViewTransition()`. The browser takes a
  snapshot of the old page, swaps in the new one, and animates between them.
- For a **shared element**, give the old and new element the same CSS `view-transition-name`. Here that's the
  list card and the detail card, `quote-<id>`.
- **Every name must be unique on the page.** A duplicate makes the browser skip the transition and log an error.
- It works in Chrome and Edge. Other browsers simply navigate without animation.
- Respect `prefers-reduced-motion` (turn the animations off in `styles.css`).

## 7. The bug I caught and made the agent fix

- **Symptom:** page 2 → open a quote → browser Back → **page 1**. The Network tab showed
  `GET /api/quotes?page=1&size=10`.
- **Wrong assumption:** the page was `signal(1)` inside `QuoteList`. That was fine on Day 15 (one screen), but
  with routing, **navigating away destroys the page component**, and coming back creates a new one, so all
  its local state resets.
- **Fix:** keep the page in the **URL**: `/quotes?page=2`, the same `page` the API takes. The routed page
  reads it as an input and passes it to the list. Next/Previous call `router.navigate(['/quotes'], { queryParams: { page } })`.
- **Lesson:** **state that should survive navigation belongs in the URL**: the page, filters, the selected
  tab. A bonus is that Back, refresh and shared links all work.
- 73 green tests and the lazy-chunk build didn't catch it. Only clicking through the real flow did.

## 8. Things that looked like bugs but weren't

- Typing a URL (or F5) **reloads the whole app**. My token is kept **in memory only** (Day 14), so every reload
  logs me out. That's why `/quotes/abc` and `/nope` → "Go to the quotes" both ended at the login page.
- The guard runs **before** the param check, so `/quotes/abc` logged out → login → then "Invalid quote id".
- In-app links and Back/Forward don't reload, so the token survives.

## 9. Verification I did

| Check | Result |
|---|---|
| `npm test` | 75 passed; 61 after removing the Signal form and its 14 tests |
| `npm run build` | Lazy chunks: quote-list-page, quote-detail-page, login-page, not-found |
| Guard redirect / pass + returnUrl | Redirect to `/login?returnUrl=…`, then back after login |
| Lazy chunk in Network | A new chunk appears only when I open a quote |
| Invalid param `/quotes/abc` | "Invalid quote id", no request |
| Unknown route `/nope` | "Page not found" |
| Refresh | Back to login (the token is in memory) |
| Back after page 2 | Page 1 before the fix → page 2 after |

## 9b. Project structure: page vs component, and separate files

- **Page vs component.** A `-page` component is what the router shows: it reads and validates the URL.
  It wraps a plain component that does the UI work and knows nothing about the router.
  - `quote-detail-page` (`:id` string → `parseQuoteId`, back link, "Invalid quote id")
    → `quote-detail` (gets a number, calls `GET /api/quotes/{id}`, shows loading / quote / 404 / error).
  - `quote-list-page` (`?page=`) → `quote-list` (cards + pager).
  - `login-page` (`returnUrl`, `expired`) → `login-form` (the form itself).
  - The plain components are reusable and can be tested without any routing.
- **One folder per component, separate files.** `quote-list/quote-list.ts`, `.html`, `.css`, `.spec.ts`,
  the layout `ng generate component` creates (no `.component` suffix since Angular 20). The decorator uses
  `templateUrl: './quote-list.html'` and `styleUrl: './quote-list.css'`.
  - Inline `template`/`styles` are fine for tiny components. Anything with real markup is easier to read and
    review in separate files.
  - Two stylesheets → `styleUrls: ['../../shared/form.css', './x.css']`.
  - **Gotcha when moving CSS out of a TS string:** escapes change. `content: '\\201C'` in a template literal
    must become `content: '\201C'` in the `.css` file.
  - Don't create empty spec files just to fill the folder: a spec should prove something.
- **Removing code for a focused submission.** Day 16 keeps only the Reactive form. The Signal Forms version
  stays in Day 14 piece 2 and Day 15, so nothing is lost.

## 10. Testing routing

- `RouterTestingHarness.create()` + `harness.navigateByUrl('/quotes/5')` drives the **real routes**:
  lazy pages, guard, input binding.
- Check where you ended up with `router.parseUrl(router.url)` (path + `queryParams`), not by comparing
  encoded strings.
- Test a guard on its own with `TestBed.runInInjectionContext(() => authGuard(route, state))`, because it
  uses `inject()`.
- `HttpTestingController.expectNone(...)` proves that an invalid id or a redirect sent **no** API request.

## 11. What breaks if the API's detail route or id field changes

- Detail route moves → every detail shows "Quote not found".
- `id` becomes a GUID → every real id is "Invalid quote id".
- `id` renamed → links become `/quotes/undefined`, and the duplicate `view-transition-name`s kill the animation.
- `id` becomes a `long` → ids above 2147483647 are rejected by the client but accepted by the API.
- The id rule is copied from the API's `{id:int}`, so both sides must change together.

## 12. Commands I used

```powershell
robocopy day-15\piece1-HttpClient-Interceptors\quotes-ui day-16\routing-lazingloads-gaurds\quotes-ui /E /XD node_modules .angular dist
cd day-16\routing-lazingloads-gaurds\quotes-ui; npm install
cd C:\Thinkschool\day-12\piece2\QuotesApi; dotnet run
npm start
npm test
npm run build
```

## 13. Interview questions to practise

1. What's the difference between `component:` and `loadComponent:` in a route?
2. How do you **prove** a route is lazy-loaded? (Two ways.)
3. Why can one static import break lazy loading without any error?
4. Why return a `UrlTree` from a guard instead of calling `router.navigate()`?
5. Does an Angular guard protect your data? What does?
6. Why is a route param always a string, and what do you do about it?
7. What's the difference between "Invalid quote id" and "Quote not found" in this app?
8. What does `withComponentInputBinding()` do?
9. Why must `view-transition-name` be unique?
10. Why did Back reset the list to page 1, and why is the URL the right place for that state?
11. What's the difference between `quote-detail-page` and `quote-detail`, and why split them?
12. When would you use an inline `template` instead of `templateUrl`?

## 14. One-line summary

Real URLs, lazy pages proven in the Network tab, a guard that redirects with `returnUrl`, an `id` param
checked against the API's `{id:int}`, and the lesson that state which must survive navigation belongs in the URL.
