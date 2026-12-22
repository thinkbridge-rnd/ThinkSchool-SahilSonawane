# Day 14 Task 1: Create-quote form from a brief, verified — Learning Notes

## 1. What I did, in one minute

- Added a **"Add a quote" form** to the Day-13 app. It saves to my real Week-1 API with `POST /api/quotes`.
- Added a small **login form**, because creating a quote needs a Bearer token.
- An **AI agent wrote the code** from my brief. I checked every form state with the keyboard, axe and
  DevTools, **caught one wrong assumption** (a disabled Save button loses keyboard focus), and made the
  agent fix it.
- Moved the files into a **folder structure** (`auth/`, `quotes/`, `shared/`) so the app is easier to read.

| Part | Where |
|---|---|
| API (unchanged) | `day-5/piece6/QuotesApi` on `http://localhost:5115` |
| Angular app | `day-14/piece1/quotes-ui` on `http://localhost:4200` |
| Brief + agent's first output | `day-14/piece1/agent-output.md` |
| Bug + agent's fix | `day-14/piece1/agent-fix-output.md` |
| Verification log | `day-14/piece1/README.md` |

## 2. The real API contract I gave the agent

| Endpoint | Request | Answer |
|---|---|---|
| `POST /api/auth/login` | `{ email, password }` | 200 `{ access_token, refresh_token, expires_in }` · 401 |
| `POST /api/quotes` (Bearer, scope `quotes.write`) | `{ author, text }` | **200** `{ id, author, text, ownerId }` · 400 · 401 · 403 |

Rules from `CreateQuoteRequestValidator.cs`, checked **after trimming**:

| Field | Rule |
|---|---|
| `author` | not empty or whitespace, **2–100** characters |
| `text` | not empty or whitespace, **5–1000** characters |

Details that matter, and that an agent easily guesses wrong:
- `ownerId` is **not** sent. The API takes it from the token.
- Success is **200**, not 201.
- 400 error keys are **PascalCase**: `errors.Author`, `errors.Text`, and `errors.Quote` for a domain error.
- The login response is **snake_case**: `access_token`, not `accessToken`.

**Why a precise brief matters:** the agent only knows what I write down. Every vague line is a place where it
has to guess.

## 3. New concepts

### 3.1 Typed Reactive Forms
```ts
readonly form = new FormGroup({
  author: new FormControl('', { nonNullable: true, validators: [trimmedLength(2, 100)] }),
  text:   new FormControl('', { nonNullable: true, validators: [trimmedLength(5, 1000)] }),
});
```
- `nonNullable: true` makes the value a `string` (never `null`), and `reset()` goes back to `''`.
- `form.getRawValue()` is typed: `{ author: string; text: string }`.
- Angular 21 also has **Signal Forms**, but they're experimental. Reactive Forms are the stable choice.

### 3.2 A custom validator that matches the server
`Validators.required` accepts `"   "`, and `Validators.minLength(2)` counts spaces. The API **trims first**.
So I wrote one validator that does exactly what the server does:

```ts
export function trimmedLength(min: number, max: number): ValidatorFn {
  return control => {
    const length = (control.value ?? '').trim().length;
    if (length === 0) return { required: true };
    if (length < min || length > max) return { trimmedLength: { min, max, actual: length } };
    return null;
  };
}
```
**Rule:** client validation is only for user experience. The server is the real check. The two must agree,
or users see "OK" and then get a 400.

### 3.3 Form states
| State | What the user sees |
|---|---|
| empty / invalid | errors under the fields, focus on the first invalid field, **no request sent** |
| submitting | "Saving…", a second click or Enter does nothing |
| success | "Quote #N saved.", form cleared |
| server error 400 | message from the API on the right field |
| 401 / 403 | back to the login form, "session expired" |
| network / 500 | "Could not save the quote. Try again.", typed values kept |

Errors appear only after the user has **touched** a field or **tried to submit**, never on a fresh form.

### 3.4 Mapping server errors onto fields
```ts
for (const [key, messages] of Object.entries(err.error.errors)) {
  const field = FIELDS.find(f => f.name === key.toLowerCase());   // "Author" → author
  if (field) this.form.controls[field.name].setErrors({ server: messages.join(' ') });
  else unmatched.push(...messages);                                // e.g. "Quote" → form-level alert
}
```
- `setErrors({ server })` shows the API's message under the field. When the user types again, Angular re-runs
  the validators and the server error goes away.
- **Unknown keys go to a form-level message.** This is the safety net when the contract changes: the user
  still sees *why* the save failed.

### 3.5 Accessibility wiring
| Piece | Why |
|---|---|
| `<label for="quote-author">` | the screen reader reads the field's name |
| `aria-invalid="true"` | it reads "invalid entry" |
| `aria-describedby="quote-author-hint quote-author-error"` | it reads the hint **and** the error when the field gets focus |
| `role="alert"` on the form-level error | read out immediately |
| `aria-live="polite"` on "Quote #N saved." | read out when the content changes; the element must **already be in the DOM** |
| focus the first invalid field after a failed submit | keyboard users land where the problem is |

**`afterNextRender`:** I move focus only **after** Angular has drawn the error. If focus moves first, the
screen reader reads the field before the error text exists.

### 3.6 Login, token and interceptor
- `AuthService` keeps the token in a **signal in memory**. A refresh logs you out; that's fine for this task.
- A functional **`HttpInterceptorFn`** adds `Authorization: Bearer <token>` to every request, so the services
  don't need to know about auth.
- `App` uses `@if (auth.isLoggedIn())` to show either the login form or the quote screens. No router is needed.

## 4. The bug I caught and made the agent fix

**What the agent wrote** (because my brief said so): `<button type="submit" [disabled]="state() === 'submitting'">`

**What I saw:** with the keyboard on Slow 3G, I pressed Enter on Save, waited for "Quote #N saved.", then
pressed Tab. **Focus jumped back to the top of the page.**

**Why:**
- Chrome removes focus from an element **the moment it becomes disabled**.
- So while saving, focus fell off to the page body, and the next Tab started from the top.
- A keyboard or screen-reader user loses their place after **every** save.

**The fix:**
```html
<button type="submit" [attr.aria-disabled]="state() === 'submitting' ? 'true' : null">
```
- `aria-disabled` tells screen readers the button is unavailable, but the button **keeps focus**.
- Double submit was already blocked by a guard: `if (this.state() === 'submitting') return;`.
  `disabled` was never needed for that.
- Same fix in the login form. New regression test. Re-checked in the browser: focus stays, and there is
  only one POST.

**Lessons:**
- All 25 tests were green. **No test checked focus**, so only a real keyboard check found the bug.
- The wrong assumption was **in my own brief**. Reviewing agent code also means questioning your own spec.
- jsdom probably doesn't blur disabled elements like Chrome does. The unit test pins the fix, but the
  **browser is the real proof**.

## 5. How I verified (keyboard, axe, states)

| # | Check | Result |
|---|---|---|
| 1 | Wrong password | 401, "Email or password is wrong." ✅ |
| 2 | Empty submit | errors, focus on Author, no POST ✅ |
| 3 | `"   "` / `"hi"` | "Author is required.", Text length error, no POST ✅ |
| 4 | Valid save | 200, "Quote #N saved.", form cleared ✅ |
| 5 | Slow 3G + Tab after save | **focus lost → bug → fixed** ✅ |
| 6 | Enter twice while saving | one POST ✅ |
| 7 | API stopped | "Could not save the quote. Try again.", values kept ✅ |
| 8 | axe DevTools | **0 issues** ✅ |
| 9 | Tests | **26/26 passed** ✅ |

**Tools:**
- **DevTools Network throttling (Slow 3G)** makes the "submitting" state last long enough to test it.
- **axe DevTools** (browser extension) scans the page for missing labels, bad ARIA and contrast.
  0 issues doesn't mean "accessible": axe can't test focus order. Row 5 proves that.
- **Keyboard only:** Tab, Shift+Tab, Enter. Can you reach everything, and do you always see where you are?

## 6. Testing forms in Angular

- Type into a field: `input.value = 'Seneca'; input.dispatchEvent(new Event('input'));`
- Submit: `form.dispatchEvent(new Event('submit'))`. Angular's `(ngSubmit)` listens to it.
- `http.expectNone('/api/quotes')` proves an invalid form **sent nothing**.
- `req.request.body` checks the exact payload: trimmed, and **only** `{ author, text }`.
- `document.activeElement` checks where focus is.
- Outputs: `fixture.componentInstance.created.subscribe(q => ...)`.
- Edge test: **exactly 100 / 1000 characters must pass**, 101 / 1001 must fail.

## 7. What breaks if the quote contract changes

| Change | What happens |
|---|---|
| `text` → `content` | every save → 400 `errors.Content` → shown as a form-level error. List and detail show blank text. |
| New required field `source` | every save → 400 → form-level error, until I add the field |
| Text max 1000 → 500 | client allows 501–1000, server says 400 on the Text field (degrades well), but the hint and counter are wrong |
| Author max 100 → 200 | client wrongly blocks 101–200 and never asks the server |
| Error keys change case | nothing breaks (case-insensitive match) |
| 200 → 201 | nothing breaks (any 2xx is success) |

**The limits live in two places** (C# and TypeScript), and nothing keeps them in sync. Protection: generate
the types and limits from the API's OpenAPI document, or add a contract test.

## 8. Things that went wrong on the way (and why)

| Problem | Cause | Fix |
|---|---|---|
| Login 404 in Postman | trailing **space** in the URL (`/api/auth/login `) | delete the space |
| Login 401 | wrong password | log `WrongPassword` vs `UnknownUser` tells which |
| New password didn't work | the seeder **skips** an existing user, so the DB kept the old password | use the old password |

**Lesson:** read the server log before guessing. It said exactly what was wrong each time.

## 9. Folder structure

```
src/app/
  app.*                       root: login vs. logged-in, interceptor registration
  auth/                       auth.service, auth.interceptor, login-form/
  quotes/                     quote.ts, quotes.service.ts, quote-list/, quote-detail/, quote-form/
  shared/form.css             styles for both forms
```
Group by **feature** (auth, quotes), not by type (all components in one folder). When the files moved, only
the **import paths** changed.

## 10. Commands I used

```powershell
# Copy the Day-13 app
robocopy day-13\piece2\quotes-ui day-14\piece1\quotes-ui /E /XD node_modules .angular dist
cd day-14\piece1\quotes-ui; npm install

# Terminal 1: API
cd day-5\piece6\QuotesApi; dotnet run

# Terminal 2: UI + tests
cd day-14\piece1\quotes-ui
npm start
npm test

# Check the seed password
dotnet user-secrets list
```

## 11. Interview questions to practise

1. Why must client validators match the server? What happens if they don't?
2. Why isn't `Validators.required` enough for "author is required"? (Hint: `"   "`.)
3. How do you show a 400 from the API on the right form field?
4. What's the difference between `disabled` and `aria-disabled`? When would you use each?
5. What does `aria-describedby` do? Why point it at both the hint and the error?
6. Why must an `aria-live` region exist in the DOM *before* its text changes?
7. Why move focus after a failed submit, and why wait for `afterNextRender`?
8. What does an HTTP interceptor do? Why use one instead of adding the header in each service?
9. axe found 0 issues, yet the form had a keyboard bug. Why?
10. How do you stop a double submit?

## 12. One-line summary

**The form matched my API's real limits (trimmed 2–100 / 5–1000, only `{ author, text }`, 400 keys mapped
onto fields), but the bug no test or axe caught was a `disabled` Save button that threw keyboard focus back to
the top of the page. A real keyboard check found it, and `aria-disabled` fixed it.**
