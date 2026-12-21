# Day 13 Task 1: Angular quote list with an AI agent — Learning Notes

## 1. What I did, in one minute

- Built a small **Angular 21** page that shows quotes from my **real Week-1 API** (`GET /api/quotes?page=&size=`).
- An **AI agent wrote the code** from my brief. I **reviewed it like a senior** reviews a junior's first PR.
- I found real problems, made the agent fix them, and tested every state of the page.

| Part | Where |
|---|---|
| API (unchanged) | `day-5/piece6/QuotesApi` on `http://localhost:5115` |
| Angular app | `day-13/piece1/quotes-ui` on `http://localhost:4200` |
| Link between them | dev proxy: `/api` → `http://localhost:5115` |
| Agent's first output (unedited) | `day-13/piece1/agent-output.md` |
| Agent's fixes | `day-13/piece1/agent-fix-output.md` |

## 2. Why this task matters

- At work, AI will write a lot of code. **My job is to check it**, not just copy it.
- AI learned from old code, so it often uses **old Angular habits**. I must spot them.
- "Don't ship what you can't explain" — now for the frontend too.

## 3. The new Angular ideas, in plain words

### 3.1 Standalone component
- Old Angular: every component had to be registered in an `NgModule`.
- New Angular: a component is **standalone** — it lists what it needs itself.
- In Angular 19+ this is the default, so you don't even write `standalone: true`.
- 🚩 **Red flag in AI code:** an `NgModule` appearing in a new app.

### 3.2 Signal = a box that tells Angular when it changes
```ts
authorFilter = signal('');      // make the box
authorFilter();                 // read it (call it like a function)
authorFilter.set('Seneca');     // change it → Angular updates the screen
```

### 3.3 computed = a formula, like an Excel cell
```ts
visibleQuotes = computed(() =>
  this.quotes().filter(q => q.author.toLowerCase().includes(this.authorFilter().toLowerCase())));
```
- It uses **two signals**: `quotes` and `authorFilter`.
- Change **either one** and it recalculates by itself. I tested both:
  - typing in the filter → `authorFilter` changed → list updated;
  - clicking Next → `quotes` changed → list updated.

### 3.4 `@for` with `track`
```html
@for (q of visibleQuotes(); track q.id) {
  <li>{{ q.author }}: {{ q.text }}</li>
} @empty {
  <li>No quotes on this page.</li>
}
```
- `track q.id` = "recognise each row by its id". When the list changes, Angular updates only the rows that changed.
- `track` is **required**. 🚩 Red flags: missing `track`, or `track $index` on a list that changes.
- `@empty` = what to show when the list is empty.
- `@if` / `@for` replace the old `*ngIf` / `*ngFor`.

### 3.5 `inject()` instead of constructor injection
```ts
private http = inject(HttpClient);       // modern ✅
constructor(private http: HttpClient)    // older style 🚩
```

### 3.6 Zoneless — the "explain it" question
- **Before:** a library called **zone.js** watched every click, timer and HTTP response.
  After **any** of them, Angular checked the **whole page** "just in case".
- **Zoneless:** zone.js is gone. Angular updates the screen **only when told**:
  - a **signal** changes,
  - a template event fires (click, typing),
  - or `markForCheck()` is called.
- **The practical danger:** if you write `this.items = data` (a plain field) inside an HTTP `subscribe`,
  **the screen may not update**. With `this.quotes.set(data)` it always does.
- **Rule I follow:** everything the template shows lives in a signal.
- Angular 21 apps are zoneless **by default**. How I checked: no `zone.js` in `package.json`,
  no `polyfills` in `angular.json`, nothing about zones in `app.config.ts`.

### 3.7 Dev proxy (why no CORS problem)
- The browser blocks `localhost:4200` from calling `localhost:5115` unless the API allows it (**CORS**).
- Instead of changing the API, Angular's dev server **forwards** `/api/...` to 5115.
- `proxy.conf.json` + `"proxyConfig": "proxy.conf.json"` in `angular.json`.
- The code uses **relative URLs** (`/api/quotes`). 🚩 Red flag: a hard-coded `http://localhost:5115`.

## 4. How I wrote a good brief

A good brief gives the agent **facts it can't guess**:
- the **exact** endpoint, parameters, limits and field names (`id, author, text, ownerId`);
- "the response is a **plain array**, no wrapper" (agents love to invent `{ items: [] }`);
- "the app is **zoneless**, keep it that way";
- "relative URLs only";
- the rules: no NgModule, use `inject()`, use `@for` with `track`, state only in signals;
- "show the full content of every file" (I need the output verbatim).

## 5. My PR review checklist (reuse it!)

| Check | First output |
|---|---|
| Standalone, no NgModule | ✅ |
| `inject()`, not constructor injection | ✅ |
| Field names match the real API | ✅ |
| Relative URL | ✅ |
| `@for` with `track` + `@empty` | ✅ |
| All template state in signals (zoneless-safe) | ✅ |
| **Empty state correct?** | ❌ |
| **Paging stops at the end?** | ❌ |
| **Tests still green?** | ❌ |

## 6. The bugs I caught and made the agent fix

1. **Wrong assumption — one message for two different situations.**
   An empty page from the API and a filter with no match both said "No quotes match."
   → Fixed: "No quotes on this page." vs `No quotes match "zzz".`
2. **"Next" never stopped.** You could click into thousands of empty pages.
   → Fixed: `isLastPage` computed (fewer than 10 quotes = last page) disables Next.
3. **A red test left behind.** The agent even said so, but didn't fix it.
   → Fixed: the test provides `HttpClient` (testing version), answers the startup request, checks the "Quotes" heading. 2/2 pass.

**Lesson:** the agent got the *Angular* right and the *behaviour* wrong. Its code compiled and looked clean —
only **clicking through the states** showed the problems.

## 7. States I tested (always test these!)

| State | How I triggered it |
|---|---|
| Normal list | page 1 |
| Computed reacts to `authorFilter` | type `Author 3` |
| Computed reacts to `quotes` | click Next |
| Filter matches nothing | type `zzz` |
| Empty page from the API | go past the last page |
| Last page edge | my count is an exact multiple of 10 → Next needs one extra click |
| Error | stop the API, click Next |
| Tests | `ng test --watch=false` |

## 8. What breaks if the API contract changes

- **Route or `page`/`size` renamed** → 404 / 400 → only the error message shows.
- **GET needs login** → 401 → only the error message shows.
- **Response wrapped** (`{ items, total }`) → the list crashes (expects an array).
- **Field renamed** (`author` → `authorName`) → the worst one: **still compiles**, names show blank,
  typing in the filter throws. TypeScript interfaces are promises, not runtime checks.
- **`id` becomes a GUID** → still fine.
- **Protection:** generate the types from the API's OpenAPI document, or add a contract test.

## 9. Known limits (accepted, not fixed)

- The filter searches only the current page — the API has no author filter.
- No retry button after an error.
- Create/delete quotes need a login flow (token + interceptor) — out of scope.

## 10. Commands I used

```powershell
npm install -g @angular/cli
ng new quotes-ui --style=css --ssr=false --routing=false --skip-git
ng serve
ng test --watch=false
```
`--skip-git` matters: without it, Angular could create a second git repo inside my repo.

## 11. Interview questions to practise

1. What does zoneless change about change detection? What can go wrong with a plain field?
2. What is a signal? What is `computed`? When does `computed` recalculate?
3. Why does `@for` need `track`? Why is `track $index` risky?
4. `inject()` vs constructor injection — what's the difference?
5. How do you avoid CORS during development without touching the API?
6. You get AI-generated Angular code — what do you check first?
7. A field is renamed in the API. Why doesn't TypeScript catch it, and how would you?

## 12. One-line summary

**The agent wrote clean modern Angular, but only clicking through every state showed the wrong empty message,
the endless Next button and the broken test — review behaviour, not just code.**
