# Day 14 Task 2: The create-quote form again, with Signal Forms

The same "Add a quote" form as piece 1, rebuilt with Angular **Signal Forms** (`@angular/forms/signals`,
experimental in 21.2.28). It still posts to my real Week-1 API. An agent wrote it from my brief. I verified
pristine/dirty/touched, validators, and a clean and failed submit, caught one wrong assumption about my
API's 400 contract, and had it fixed.

| File | What |
|---|---|
| `agent-output.md` | (1) My brief + (2) the agent's Signal Forms component and template, plus what Signal Forms does *not* do |
| `agent-fix-output.md` | The bug, my fix request, the fix |
| `quotes-ui/` | Piece-1 app + `quotes/quote-form-signal/` (rendered). The reactive `quote-form/` is kept for comparison. |

## Endpoint and fields

`POST /api/quotes` on my Week-1 API (`day-5/piece6/QuotesApi`, `http://localhost:5115`), Bearer token with
`quotes.write`.

| | |
|---|---|
| Body | `{ author, text }` only. `ownerId` comes from the token. |
| Rules (`CreateQuoteRequestValidator.cs`, after trim) | `author` 2–100, `text` 5–1000, whitespace-only is empty |
| 200 | `{ id, author, text, ownerId }` |
| 400 | ProblemDetails `errors.Author` / `errors.Text` / `errors.Quote` |
| 401 / 403 | no token / no `quotes.write` |

## Verification log

**Tests:** `npm test` → **40 passed** (piece 1's 26 + 14 new Signal Forms tests).

**Browser** (Chrome, real API, with the debug line under the form showing `dirty / touched / invalid`):

| # | State | What I did | What I saw |
|---|---|---|---|
| 1 | Pristine | Opened the form | `dirty=false touched=false invalid=true`, no errors shown |
| 2 | Dirty | Typed `a` in Author | `dirty=true touched=false`, still no error |
| 3 | Touched → validator fires | Tabbed out of Author | `touched=true`, "Author must be between 2 and 100 characters." |
| 4 | Validator (trim) | Author `"   "` | "Author is required." |
| 5 | Failed submit (client) | Save with empty fields | Both errors, focus on Author, **no POST** |
| 6 | Clean submit | Real quote | **200**, "Quote #N saved.", form empty, debug back to `dirty=false touched=false` |
| 7 | Submitting | Slow 3G, Enter twice | "Saving…", **one** POST, focus stays on Save |
| 8 | Failed submit (**real** 400) | Temporarily `AUTHOR_MIN = 1`, saved Author `a` | The API's own message under Author (key `Author` mapped). Reverted to 2. |
| 9 | Failed submit (server down) | API stopped | "Could not save the quote. Try again.", values kept |
| 10 | a11y | Keyboard-only path + axe DevTools | Visible focus throughout, **axe: 0 issues** |

Also covered in unit tests: 101 / 1001 rejected, 100 / 1000 accepted, POST body exactly trimmed
`{ author, text }`, unknown key `Quote` → form-level alert, editing Author clears its server error, 401 → logout.

## The bug I caught

The first build failed with **TS2774**. The agent typed the 400 key→field lookup as
`Record<string, FieldTree<string>>`, which assumes **every** error key the API sends has a form field. My
API also sends `errors.Quote`, which has none, so the "unknown key → form-level" branch was dead code in the
types. Fix: `Partial<Record<…>>`, covered by the "unknown 400 key" test. Details: `agent-fix-output.md`.

## Signal Forms vs Reactive Forms (same form, side by side)

| | Reactive (piece 1) | Signal Forms (piece 2) |
|---|---|---|
| Model | `FormGroup` owns the value | a plain `signal({ author, text })`; the form wraps it |
| Field state | properties (`control.touched`), not reactive | **signals** (`f.author().touched()`), work with `computed` / zoneless |
| Binding | `formControlName="author"` | `[formField]="f.author"` |
| Rules | `validators: [trimmedLength(2, 100)]` | `validate(p.author, ...)` in a schema function |
| Show errors after submit | needed my own `submitAttempted` flag | `submit()` marks all fields touched: `touched && invalid` is enough |
| Submitting state | my own `state` signal | `f().submitting()` built in |
| Server 400 errors | `control.setErrors({ server })` | **returned** from the `submit` action as `{ kind, fieldTree, message }` |
| Counter | `toSignal(valueChanges)` | `computed(() => model().text.trim().length)` |
| Focus a field | `querySelector('#id').focus()` | `field().focusBoundControl()` |
| Trimmed rule, a11y attributes, 400 parsing, double-submit guard | hand-written | **still hand-written**: no parity gain here |
| Maturity | stable, years of docs | **`@experimental`**: `[field]` was already renamed to `[formField]` within 21.x |

**My take:** Signal Forms removed real boilerplate (`submitAttempted`, the `state` signal, `toSignal`), and
its state fits a zoneless app naturally. But it is **not at parity** on what matters for this form: the
API's trimmed rules, a11y wiring and the error contract are still my code. And the API is experimental. For
production today I'd keep Reactive Forms; for new zoneless code I'd try Signal Forms and pin the version.

## What breaks if the Week-1 contract changes

| Change | What happens in this form |
|---|---|
| `text` → `content` | The model still sends `text` → every save is a 400 `errors.Content` → no field matches, so form-level error. List and detail show blank text. Fix: `QuoteModel`, the `[formField]`, `fields` lookup, `quote.ts`. |
| New required field `source` | Every save is a 400 `errors.Source` → form-level error until I add `source` to the model and the schema. |
| Text max 1000 → 500 | Client allows 501–1000, the API's 400 lands on Text (degrades well), but the hint and counter say `/ 1000`. Fix: `TEXT_MAX`. |
| Author max 100 → 200 | Client wrongly blocks 101–200; no request is ever sent. |
| Error key case changes | Nothing breaks (lowercased lookup). |
| 200 → 201 | Nothing breaks (any 2xx resolves `firstValueFrom`). |

One Signal Forms detail: the model type **is** the request body, so a renamed or added field is a single
change to `QuoteModel` plus the template. That's cleaner than piece 1, but the limits are still copied from C#.

## Run it

```powershell
cd day-5\piece6\QuotesApi; dotnet run                 # terminal 1
cd day-14\piece2\quotes-ui; npm install; npm start     # terminal 2 → http://localhost:4200
cd day-14\piece2\quotes-ui; npm test
```
