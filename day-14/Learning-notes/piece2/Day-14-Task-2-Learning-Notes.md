# Day 14 Task 2: The same form with Signal Forms — Learning Notes

## 1. What I did, in one minute

- Rebuilt the piece-1 "Add a quote" form with **Angular Signal Forms** (`@angular/forms/signals`).
- Same real endpoint (`POST /api/quotes`, `{ author, text }`), same rules, same a11y, same states.
- An agent wrote it from my brief. I verified pristine/dirty/touched, validators, and a clean and failed
  submit, caught **one wrong assumption** about my API's 400 errors, and had it fixed.
- Wrote a **Signal Forms vs Reactive Forms** comparison.

| Part | Where |
|---|---|
| API (unchanged) | `day-5/piece6/QuotesApi` on `http://localhost:5115` |
| App | `day-14/piece2/quotes-ui` (component: `quotes/quote-form-signal/`) |
| Brief + output | `day-14/piece2/agent-output.md` |
| Bug + fix | `day-14/piece2/agent-fix-output.md` |
| Log + comparison | `day-14/piece2/README.md` |

## 2. First step: check the installed version

Signal Forms is **experimental**, and its names change between minor releases. Before writing code, I checked
`node_modules/@angular/forms` → **21.2.28**:
- the binding directive is **`[formField]`** (in 21.0 it was `[field]`)
- `submit(form, { action, onInvalid })` exists
- every function is marked `@experimental`

**Lesson:** for a new API, read the installed `.d.ts` files, not memory or old blog posts. An agent trained
on 21.0 examples would write `[field]`, and it wouldn't compile.

## 3. Signal Forms in five pieces

```ts
// 1. The model is just a signal, and it IS the request body.
readonly model = signal({ author: '', text: '' });

// 2. form() wraps it in a tree of fields; the schema function adds rules.
readonly f = form(this.model, p => {
  validate(p.author, ({ value }) => trimmedLengthError(value(), 'Author', 2, 100));
  validate(p.text,   ({ value }) => trimmedLengthError(value(), 'Text', 5, 1000));
});
```
```html
<!-- 3. Bind an input to a field. -->
<input id="quote-author" [formField]="f.author" />
```
```ts
// 4. Every field state is a SIGNAL.
f.author().dirty()   f.author().touched()   f.author().invalid()   f.author().errors()
f().submitting()

// 5. submit() marks all fields touched, runs onInvalid or the action, and takes returned errors.
submit(this.f, { action: () => this.save(), onInvalid: () => this.focusFirstInvalid() });
```

**Validator return value:** `undefined` = valid; `{ kind, message }` = error.

## 4. Pristine / dirty / touched

| State | Meaning | How it changes |
|---|---|---|
| pristine | not changed yet (`dirty() === false`) | start, or after `reset()` |
| dirty | the user changed the value | typing |
| touched | the user left the field | blur, or `submit()` (marks all) |

**Rule I used:** show an error only when `touched() && invalid()`.
- Typing `a` makes the field dirty but shows no error yet, so I'm not shouting while the user types.
- Tabbing out makes it touched, and the error appears.
- Submit marks everything touched, so all errors appear. In piece 1 I needed an extra `submitAttempted` flag
  for this.

I put a small **debug line** under the form (`dirty=… touched=… invalid=…`) to watch this live in the browser.

## 5. Server errors: returned, not set

Reactive Forms: `control.setErrors({ server: msg })`.
Signal Forms: the submit **action returns** the errors, and each one names its field:

```ts
return [{ kind: 'server', fieldTree: this.f.author, message: 'Author must be between 2 and 100 characters.' }];
```
- Signal Forms puts it on `f.author().errors()`, so the same `errorFor()` shows it.
- Editing the field **clears** that server error (I tested this).
- Unknown keys (`Quote`) still go to my own form-level message.

## 6. The bug I caught and made the agent fix

**What the agent wrote:**
```ts
const fields: Record<string, FieldTree<string>> = { author: this.f.author, text: this.f.text };
const fieldTree = fields[key.toLowerCase()];
if (fieldTree) { ... } else { /* form-level error */ }
```
**What happened:** the build failed with **TS2774**: "This condition will always return true".

**Why:**
- `Record<string, X>` means "every string key has an X".
- A `FieldTree` is a function, and a function is always truthy, so TypeScript said the `if` is pointless.
- But my API **does** send keys without a field: `errors.Quote` from `Quote.Create` (e.g. "Owner is required.").
- The agent's wrong assumption: *every 400 key maps to a form field*.

**Fix:** `Partial<Record<string, FieldTree<string>>>`, so a missing key is `undefined`. The "unknown 400 key →
form-level alert" test covers it.

**Lessons:**
- A type is a **claim about the data**. `Record<string, X>` made a claim my API doesn't keep.
- Without `strict` mode it would have run correctly but **lied in the types**. Strict mode turned a contract
  mistake into a build error.
- I also proved the real 400 wiring against the **real API** by temporarily setting `AUTHOR_MIN = 1`. Mocked
  tests alone can't prove the key casing or the message text.

## 7. Verification I did

| # | Check | Result |
|---|---|---|
| 1 | Pristine | `dirty=false touched=false`, no errors ✅ |
| 2 | Dirty | `dirty=true`, no error yet ✅ |
| 3 | Touched | error appears after blur ✅ |
| 4 | `"   "` | "Author is required." ✅ |
| 5 | Empty submit | both errors, focus Author, no POST ✅ |
| 6 | Clean submit | 200, saved, reset to pristine ✅ |
| 7 | Slow 3G, Enter twice | one POST, focus stays ✅ |
| 8 | Real 400 (`AUTHOR_MIN = 1`) | API message under Author ✅ |
| 9 | API stopped | form-level error, values kept ✅ |
| 10 | axe + keyboard | 0 issues ✅ |
| 11 | Tests | 40/40 ✅ |

## 8. Signal Forms vs Reactive Forms

| | Reactive | Signal Forms |
|---|---|---|
| Value lives in | `FormGroup` | your own `signal` |
| State | plain properties | signals (zoneless-friendly) |
| Binding | `formControlName` | `[formField]` |
| Errors after submit | own `submitAttempted` flag | built in (submit marks touched) |
| Submitting | own signal | `f().submitting()` |
| Server errors | `setErrors()` | returned from the `action` |
| Focus | `querySelector().focus()` | `focusBoundControl()` |
| Trim rule, aria, 400 parsing, double-submit guard | hand-written | **still hand-written** |
| Stability | stable | experimental (names already changed) |

**Not at parity:** Signal Forms is less boilerplate, not less responsibility. The API rules, the a11y and the
error contract are still mine. **Today:** Reactive for production, Signal Forms to learn and for new zoneless
code with a pinned version.

## 9. What breaks if the contract changes

- `text` → `content`: every save is a 400 `errors.Content` → form-level error. List and detail show blank text.
- New required `source`: every save is a 400 → form-level error until it's added to the model and schema.
- Text max → 500: client allows 501–1000, the server's 400 lands on Text, but the hint and counter are wrong.
- Author max → 200: client wrongly blocks 101–200, and no request is sent.
- Key case or 200 → 201: nothing breaks.

## 10. Commands I used

```powershell
robocopy day-14\piece1\quotes-ui day-14\piece2\quotes-ui /E /XD node_modules .angular dist
cd day-14\piece2\quotes-ui; npm install
npm test
npm start
```

## 11. Interview questions to practise

1. What is the difference between pristine, dirty and touched?
2. Why show errors only when `touched && invalid`?
3. In Signal Forms, where does the form's value live? What does `form()` add on top?
4. How do server validation errors reach a field in Signal Forms vs Reactive Forms?
5. Why didn't the built-in `required()` / `minLength()` match my API?
6. What does `Record<string, X>` claim, and why did TS2774 fire?
7. Is Signal Forms at parity with Reactive Forms? What do you still write yourself?
8. Signal Forms is experimental. How do you use it safely in a project?

## 12. One-line summary

**Signal Forms made the state (dirty, touched, submitting) into signals and removed boilerplate, but not
responsibility. The trimmed API rules, the a11y and the 400 contract were still mine, and the agent's one real
mistake was a type that claimed every 400 key has a form field when my API also sends `errors.Quote`.**
