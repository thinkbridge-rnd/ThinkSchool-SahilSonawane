# Day 13 Task 2: Quote detail view, race safety and verification — Learning Notes

## 1. What I did, in one minute

- Added a **detail view** next to the Task 1 quote list. Click a quote and the right side loads it from
  `GET /api/quotes/{id}`.
- Made the page look nicer: header, two columns, cards and a loading shimmer. All of it is plain CSS.
- An **AI agent wrote the code** from my brief. I reviewed it, **caught one wrong assumption**, made the
  agent fix it, then tested every state in the browser.

| Part | Where |
|---|---|
| API (unchanged) | `day-5/piece6/QuotesApi` on `http://localhost:5115` |
| Angular app | `day-13/piece2/quotes-ui` on `http://localhost:4200` |
| Agent's first output (unedited) | `day-13/piece2/agent-output.md` |
| Agent's fix | `day-13/piece2/agent-fix-output.md` |

## 2. The real API I used

| Endpoint | Answer |
|---|---|
| `GET /api/quotes?page=1&size=10` | 200 + `[{ id, author, text, ownerId }]`, or `[]` past the last page |
| `GET /api/quotes/{id}` | 200 + one quote, or **404 with an empty body** |

The "empty body" detail matters. The app must check only the **status code** (404) and never try to read an
error message from the body.

## 3. The states of the detail card

A screen is not "loaded or not". It has **states**, and each one needs its own message:

| State | When | What the user sees |
|---|---|---|
| idle | nothing selected yet | "Select a quote" |
| loading | request on the way | grey shimmer |
| loaded | 200 | quote text, author, `#id` |
| not-found | 404 | "Quote not found" |
| error | anything else (500, 504, no network) | "Could not load the quote (HTTP 504)" + **Try again** |

The agent wrote this as **one type**, a "discriminated union":

```ts
type DetailState =
  | { status: 'idle' }
  | { status: 'loading'; id: number }
  | { status: 'loaded'; quote: Quote }
  | { status: 'not-found'; id: number }
  | { status: 'error'; id: number; httpStatus: number };
```

Why this is nice: the card is always in **exactly one** state. You can't get "loading AND error" at the
same time by mistake, which can happen with separate `loading` / `error` / `quote` signals.

## 4. The big new idea: the stale-response race

### 4.1 The problem
1. I click quote **1**. Request 1 starts and is slow.
2. I click quote **2**. Request 2 starts and is fast.
3. Answer 2 arrives, and the card shows quote 2. ✅
4. **Answer 1 arrives late**, and a naive app shows quote 1. ❌ The user clicked 2 but sees 1.

This is called a **race condition**: the answers arrive in a different order than the clicks.

### 4.2 The fix: `switchMap`

```ts
readonly state = toSignal(
  toObservable(this.quoteId).pipe(
    switchMap(id => (id === null ? of(IDLE) : this.load(id))),
  ),
  { initialValue: IDLE },
);
```

Read it step by step:
- `toObservable(this.quoteId)` turns the selected-id **signal** into a stream of ids.
- `switchMap` says: "for every new id, start a new request, and **cancel the old one**."
- `toSignal(...)` turns the result back into a **signal** for the template (zoneless-safe).

**Rule:** the latest click always wins. The old request is aborted, so its late answer has
**nowhere to go**.

### 4.3 How I proved it
- **In the browser:** I made a custom DevTools throttle with 5,000 ms latency, clicked quote 1, then quickly
  quote 2. The Network tab showed **`1 → (canceled)`** and **`2 → 200`**.
- **In a unit test:** select 1 → select 2 → check `req1.cancelled === true` → answer 2 → check that only
  quote 2 is shown.

My first browser try showed only 200s. The local API answers in milliseconds, faster than anyone can click,
so there was nothing to cancel. **To test a race, you must make the requests slower than your clicks.**

### 4.4 Other ways to solve it (for the interview)
- `httpResource()` / `rxResource()`: newer Angular helpers that also drop stale answers.
- An **id check**: when an answer arrives, ignore it if its id isn't the current selection.
- `switchMap` is the classic answer and the one I can explain line by line.

## 5. The bug I caught and made the agent fix

**What the agent wrote:** the error message said *"Select the quote again to retry."*

**Why it didn't work:**
- Clicking the same quote sets the **same value** on the `selectedId` signal.
- A **signal does not notify when the value doesn't change** (`5` → `5` is "no change").
- So `toObservable` never emitted, no request was sent, and **the click did nothing**.

**The agent's wrong assumption:** "re-selecting reloads."

**The fix:**
```ts
private readonly retry$ = new Subject<void>();

readonly state = toSignal(
  merge(toObservable(this.quoteId), this.retry$.pipe(map(() => this.quoteId()))).pipe(
    switchMap(id => (id === null ? of(IDLE) : this.load(id))),
  ),
  { initialValue: IDLE },
);

retry(): void { this.retry$.next(); }
```
- A **Try again** button sends its own event (`retry$`), so it doesn't depend on the signal changing.
- `merge` puts both streams into the **same** `switchMap`, so the race protection stays.
- New test: 500 → click Try again → new `GET /api/quotes/1` → 200 → quote shown.

**Lesson:** the code looked clean and the tests were green, yet the message promised something the
code couldn't do. Only clicking through the error state showed it.

## 6. My PR review checklist (Task 1 + new items)

| Check | Result |
|---|---|
| Field names match the API (`id, author, text, ownerId`) | ✅ |
| Relative URL `/api/quotes/${id}` | ✅ |
| 404 handled by status, body not read | ✅ |
| No `any` / `$any()` (Task 1's `$any($event.target)` was removed) | ✅ |
| Errors typed as `HttpErrorResponse` | ✅ |
| No swallowed errors: every failure ends in a visible state | ✅ |
| Race safe (`switchMap`) | ✅ |
| Zoneless: template state only in signals | ✅ |
| **Does the error message's promise actually work?** | ❌ → fixed |

**Swallowed error** means a `catchError` that returns nothing or an empty list, so the user sees a blank page
and never learns that something failed. Here `catchError` always returns a **not-found** or **error** state,
so nothing is hidden.

## 7. States I tested in the browser

| # | State | How | Result |
|---|---|---|---|
| 1 | Loading | DevTools throttling, click a quote | shimmer ✅ |
| 2 | Race | 5 s latency, click 1 then 2 fast | `1 (canceled)`, `2 200`, card shows 2 ✅ |
| 3 | Error | stop the API, click a quote | "HTTP 504" + Try again ✅ |
| 4 | Retry | start the API, click Try again | quote loads ✅ |
| 5 | Empty | filter `zzz` | `No quotes match "zzz".` ✅ |
| 6 | 404 | `curl.exe -i http://localhost:5115/api/quotes/999999` | `404`, `Content-Length: 0` ✅ |
| 7 | Tests | `ng test --watch=false` | **8/8 passed** ✅ |

**Why 504 and not 500?** The API was stopped, so the **Angular dev proxy** couldn't reach it and answered 504
(Gateway Timeout) itself. The red `Failed to load resource` line in the console is just the browser logging
a failed request. It doesn't mean the app swallowed the error.

## 8. Testing HTTP in Angular (how the tests work)

- `provideHttpClient()` + `provideHttpClientTesting()`: no real network; the test controls every answer.
- `http.expectOne('/api/quotes/1')`: "exactly one request to this URL must be waiting."
- `.flush(quote1)` answers 200 with data. `.flush(null, { status: 404, statusText: 'Not Found' })` answers 404.
- `fixture.componentRef.setInput('quoteId', 2)` acts like the user selecting quote 2.
- `await fixture.whenStable()` waits until the screen has updated (the zoneless way).
- `http.verify()` in `afterEach` fails the test if any request was left unanswered.

Because **I** decide the order of the answers, a race test is **repeatable**. In the browser it depends on luck
and timing.

## 9. What breaks if the Week-1 API contract changes

- **Field renamed** (`text` → `body`): **still compiles**, but the text shows blank with no error.
  The `Quote` interface is only a promise to TypeScript; the real JSON is never checked.
- **404 changes to another status** (for example 400): "Quote not found" becomes a general error.
- **Route moves** (`/api/v2/quotes`): every call fails and the error state shows.
- **GET needs login**: 401, shown as "HTTP 401".
- **List wrapped** (`{ items, total }`): the list breaks; it expects an array.
- **Protection:** generate types from the API's OpenAPI document, or add a contract test.

## 10. Known limits (accepted, not fixed)

- After you change page, the detail can still show a quote that isn't on the new page. That's fine; it's
  still a real quote.
- The filter searches only the current page (the API has no author filter).
- Create and delete still need a login flow, which is out of scope.

## 11. Commands I used

```powershell
# Terminal 1 (from C:\Thinkschool): copy the Task 1 app and start the API
robocopy day-13\piece1\quotes-ui day-13\piece2\quotes-ui /E /XD node_modules .angular dist
dotnet run --project day-5\piece6\QuotesApi

# Terminal 2: install and run the Angular app
cd day-13\piece2\quotes-ui
npm install
ng serve
ng test --watch=false
curl.exe -i http://localhost:5115/api/quotes/999999
```

## 12. Interview questions to practise

1. What is a stale-response race? Give a real example from a list + detail screen.
2. How does `switchMap` fix it? What happens to the old HTTP request?
3. Why didn't "select the same quote again" retry? (Hint: signals and equal values.)
4. What is the difference between `switchMap`, `mergeMap` and `concatMap`?
   (switch = cancel old; merge = run all in parallel; concat = queue one after another.)
5. What is a "swallowed error"? How do you check that an app doesn't swallow errors?
6. Why use one `DetailState` union instead of separate `loading` / `error` / `quote` signals?
7. How do you test a race in a unit test, and why is that better than testing it by hand?
8. The API renames a field. Why doesn't TypeScript catch it?

## 13. One-line summary

**`switchMap` makes the latest click always win, and I proved it with a "(canceled)" request in DevTools.
The agent's real mistake wasn't the race but a "select again to retry" message that could never work, because
a signal set to the same value doesn't notify.**
