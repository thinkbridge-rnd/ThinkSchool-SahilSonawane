# Day 14: Create-quote form from a brief, verified

The Day-13 Angular app can now **add a quote** to my real Week-1 API, behind a small **login form**.
An AI agent wrote the code from my brief. I checked every form state and the keyboard path,
caught one wrong assumption (a disabled Save button loses keyboard focus), and made the agent fix it.

| File | What |
|---|---|
| `agent-output.md` | (1) My brief + (2) the agent's form component and template |
| `agent-fix-output.md` | The bug I caught, my fix request, the agent's fix + regression test |
| `quotes-ui/` | Angular 21 app (standalone, zoneless, signals, typed Reactive Forms) |

## Endpoints and fields used

The API is my Week-1 API in `day-5/piece6/QuotesApi`, on `http://localhost:5115`. The dev server proxies `/api` to it.

| Endpoint | Request | Responses |
|---|---|---|
| `POST /api/auth/login` | `{ email, password }` | 200 `{ access_token, refresh_token, expires_in }` · 401 |
| `POST /api/quotes` (Bearer, scope `quotes.write`) | `{ author, text }` | **200** `{ id, author, text, ownerId }` · 400 ProblemDetails `errors.Author / errors.Text / errors.Quote` · 401 · 403 |

Field limits come from `CreateQuoteRequestValidator.cs`, checked **after trimming**:

| Field | API rule | Form validator |
|---|---|---|
| `author` | not empty or whitespace, 2–100 characters | `trimmedLength(2, 100)` |
| `text` | not empty or whitespace, 5–1000 characters | `trimmedLength(5, 1000)` |

`ownerId` is not a form field: the API takes it from the token.

## Folder structure (`quotes-ui/src/app`)

```
app.ts / app.html / app.css / app.config.ts   root: login vs. logged-in view, interceptor registration
auth/
  auth.service.ts            token (memory only), login(), logout()
  auth.interceptor.ts        adds "Authorization: Bearer <token>"
  login-form/login-form.ts   email + password form
quotes/
  quote.ts                   Quote + CreateQuoteRequest types
  quotes.service.ts          getQuotes, getQuote, createQuote
  quote-list/                Day 13
  quote-detail/              Day 13
  quote-form/                Day 14: the create-quote form + trimmedLength validator
shared/form.css              styles for both forms
```

## How the form handles each state

| State | Behaviour |
|---|---|
| Empty / invalid | No request. Errors appear under each field, focus goes to the first invalid field. |
| Submitting | "Saving…", `aria-disabled="true"`, `submit()` ignores a second click or Enter. |
| Success | "Quote #N saved." in an `aria-live` region, the form resets, the new quote opens in the detail panel. |
| 400 | `errors.Author` / `errors.Text` go onto the matching field. Any other key (e.g. `Quote`) becomes a form-level `role="alert"`. |
| 401 / 403 | Logged out, back to the login form with "Your session expired". |
| 0 / 5xx | Form-level "Could not save the quote. Try again.", typed values kept. |

A11y wiring: `<label for>` on every field, `aria-invalid`, and `aria-describedby` set to the hint plus
the error id (the error element only exists while there is an error). Focus moves after the next render,
so the error is already in the DOM when the screen reader reads the field.

## Verification log

**Unit tests:** `npm test` → **26 passed** (quote form 12, login form 3, interceptor 2, app 3, Day-13 detail 6).

**Manual checks** against the real API in Chrome, with DevTools Network open:

| # | What I did | What I saw |
|---|---|---|
| 1 | Logged in with a wrong password | API log `Login failed for user 1: WrongPassword` → 401. Form showed "Email or password is wrong." |
| 2 | Logged in with the right password | Logged in, quote form and list shown |
| 3 | Empty submit | Both field errors shown, focus on Author, **no** POST in Network |
| 4 | Author `"   "`, Text `"hi"` | "Author is required." and "Text must be between 5 and 1000 characters.", no POST |
| 5 | Valid quote saved | POST → **200**, "Quote #N saved.", form cleared, new quote in the detail panel |
| 6 | Slow 3G, keyboard: Enter on Save, then Tab after "saved" | **Bug:** focus jumped back to the top of the page. Fixed, see below. |
| 7 | Slow 3G, Enter twice fast while saving | Only **one** POST |
| 8 | API stopped, submit | "Could not save the quote. Try again.", typed values kept |
| 9 | axe DevTools scan (login form, and quote form with errors showing) | **0 issues** |
| 10 | NVDA on Author after empty submit | Reads the label, "invalid entry", the hint and "Author is required." |

## The bug I caught

The brief, and so the agent's code, put `[disabled]` on the Save button while saving. Chrome drops focus
from an element when it becomes disabled, so after a save, **Tab restarted at the top of the page**.
All 25 tests were green, because none of them checked focus.

**Fix:** `aria-disabled="true"` instead of `disabled`, in both forms. The button keeps focus, screen readers
still hear that it's unavailable, and the existing `submit()` guard prevents a double submit. A regression
test was added. Re-checked in the browser: focus stays on the button, and there is still only one POST.
Details: `agent-fix-output.md`.

## What breaks if the quote contract changes

| Change in the API | What happens in this form | What to update |
|---|---|---|
| **Field renamed**, e.g. `text` → `content` | The form still sends `text`, so the API sees `content` as empty → every save returns 400 with `errors.Content`. That key matches no form field, so it shows as a form-level error (the form doesn't break silently). The list and detail views would show blank text, because `Quote.text` is undefined. | `quote.ts`, the `text` control, `FIELDS` in `quote-form.ts`, the list and detail templates |
| **New required field**, e.g. `source` | The form never sends it → every save returns 400 `errors.Source` → form-level error. Nobody can add a quote until the form gets the field. | New control + validator + `FIELDS` entry + `CreateQuoteRequest` |
| **Tighter length**, e.g. text max 1000 → 500 | The client still allows 501–1000. The API rejects it with 400 `errors.Text`, which lands on the Text field, so it degrades well. But the hint and counter still say `/ 1000`. | `TEXT_MAX` in `quote-form.ts` |
| **Looser length**, e.g. author max 100 → 200 | The client blocks valid input (101–200) with no server call. Nothing visibly breaks; users are just wrongly refused. | `AUTHOR_MAX` |
| Error keys change case (`Author` → `author`) | Nothing breaks: keys are matched case-insensitively. | — |
| 200 → 201 Created | Nothing breaks: HttpClient treats any 2xx as success. | — |

The limits are written twice, in C# and in TypeScript. Nothing keeps them in sync except this table and the
400 mapping as a safety net.

## Run it

```powershell
# Terminal 1: API
cd day-5\piece6\QuotesApi; dotnet run

# Terminal 2: UI on http://localhost:4200
cd day-14\piece1\quotes-ui; npm install; npm start

# Tests
cd day-14\piece1\quotes-ui; npm test
```

Log in with the development seed user (`test@example.com`; password from `SeedUser:Password` at the time
the user was first seeded).
