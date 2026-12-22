# Day 14 Task 2: Brief + agent's first output (Signal Forms)

## 1. The brief I gave the agent

```markdown
# Brief: Create-quote form with Angular Signal Forms

## Context
- App: `day-14/piece2/quotes-ui`, a copy of piece 1. Angular **21.2.28** (check node_modules; do not assume
  21.0 API names), standalone, **zoneless**, signals, Vitest + jsdom.
- Piece 1 already has: `AuthService` + Bearer `authInterceptor`, `LoginForm`, `QuotesService.createQuote()`,
  `shared/form.css`, and the **Reactive Forms** version `quotes/quote-form/quote-form.ts`.
- Backend: my Week-1 API `day-5/piece6/QuotesApi` on `http://localhost:5115`, proxied as `/api`.
- Keep it small. Reuse the service, auth and CSS. No new libraries.

## Real API contract (do not invent fields)

POST /api/quotes (Bearer token with scope `quotes.write`)
- Body: `{ "author": string, "text": string }`. ONLY these two fields. `ownerId` comes from the token; never send it.
- Server rules (`CreateQuoteRequestValidator.cs`), checked on TRIMMED values:
  - `author`: required, not whitespace-only, 2–100 characters after trim
  - `text`:   required, not whitespace-only, 5–1000 characters after trim
- 200 (NOT 201): `{ "id", "author", "text", "ownerId" }`
- 400: ProblemDetails `{ "title": "Quote validation failed.", "errors": { "Author": [...], "Text": [...] } }`.
  Keys are PascalCase; a domain failure may come under `"Quote"`.
- 401: no or expired token. 403: no `quotes.write`.

## Build
- New component `quotes/quote-form-signal/quote-form-signal.ts` (`QuoteFormSignal`), using **Signal Forms**
  from `@angular/forms/signals`: a `signal<{ author: string; text: string }>` model, `form(model, schema)`,
  `[formField]` bindings, and `submit()`.
- Validators must match the server exactly. Built-in `required()` / `minLength()` do not trim, so use
  `validate()` with a trimmed-length rule. Send trimmed values.
- States: errors shown only when the field is touched (submit marks all fields touched);
  "Saving…" while `submitting()`; no double submit; success "Quote #<id> saved." + reset (value, touched
  and dirty); 400 → errors returned from the submit action onto the matching field, unknown keys
  form-level; 401/403 → logout + `sessionExpired`; 0/5xx → form-level "Could not save the quote. Try
  again.", keep the values.
- Same a11y as piece 1: `<label for>`, `aria-invalid`, `aria-describedby` = hint + error, `role="alert"`,
  `aria-live` success, focus the first invalid field after a failed submit, and `aria-disabled` (not
  `disabled`) on Save while saving (the piece-1 fix).
- A small debug line showing dirty / touched / invalid per field, for verification.
- `App` renders `QuoteFormSignal`; keep the reactive form file for comparison.

## Tests (Vitest)
pristine / dirty / touched; empty submit (no request, focus Author); whitespace-only; 101 / 1001 invalid,
100 / 1000 valid; clean submit body + reset; double submit → one request; 400 Author → field + focus;
editing clears the server error; unknown key → form-level; 500 keeps the values; 401 → logout.

## Also answer
- Anything Signal Forms does NOT do for you that Reactive Forms did (don't claim parity).
- Any assumption you made that is not in this brief.
```

## 2. The agent's first output: the Signal Forms component + template

Files: new `quotes/quote-form-signal/quote-form-signal.ts` + `quote-form-signal.spec.ts` (14 tests);
`app.ts` / `app.html` / `app.spec.ts` now render `<app-quote-form-signal>`.

First build: **failed** with TS2774 on line 197 (see `agent-fix-output.md`). The code below is the first
output, unchanged; the bug is the `const fields: Record<...>` line in `handleError`.

### `quotes/quote-form-signal/quote-form-signal.ts`

```ts
import { Component, Injector, afterNextRender, computed, inject, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FieldTree, FormField, form, submit, validate } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { Quote } from '../quote';
import { QuotesService } from '../quotes.service';

// Must match CreateQuoteRequestValidator in day-5/piece6/QuotesApi.
export const AUTHOR_MIN = 2;
export const AUTHOR_MAX = 100;
export const TEXT_MIN = 5;
export const TEXT_MAX = 1000;

// The form model IS the request body of POST /api/quotes: only these two fields.
interface QuoteModel {
  author: string;
  text: string;
}

const EMPTY: QuoteModel = { author: '', text: '' };

// Same rule as the API: whitespace-only is empty, length is checked AFTER
// trimming. The built-in required()/minLength() do not trim, so "   " would pass.
function trimmedLengthError(value: string, label: string, min: number, max: number) {
  const length = value.trim().length;
  if (length === 0) {
    return { kind: 'required', message: `${label} is required.` };
  }
  if (length < min || length > max) {
    return { kind: 'trimmedLength', message: `${label} must be between ${min} and ${max} characters.` };
  }
  return undefined;
}

@Component({
  selector: 'app-quote-form-signal',
  imports: [FormField],
  styleUrl: '../../shared/form.css',
  template: `
    <form class="card" novalidate (submit)="onSubmit($event)" aria-labelledby="quote-form-title">
      <h2 id="quote-form-title">Add a quote <small>(Signal Forms)</small></h2>

      @if (formError(); as message) {
        <p class="form-error" role="alert">{{ message }}</p>
      }

      <div class="field">
        <label for="quote-author">Author</label>
        <input
          id="quote-author"
          type="text"
          autocomplete="off"
          aria-required="true"
          [formField]="f.author"
          [attr.aria-invalid]="errorFor(f.author) ? 'true' : null"
          [attr.aria-describedby]="errorFor(f.author) ? 'quote-author-hint quote-author-error' : 'quote-author-hint'"
        />
        <p id="quote-author-hint" class="hint">{{ authorMin }}–{{ authorMax }} characters.</p>
        @if (errorFor(f.author); as message) {
          <p id="quote-author-error" class="error">{{ message }}</p>
        }
      </div>

      <div class="field">
        <label for="quote-text">Text</label>
        <textarea
          id="quote-text"
          aria-required="true"
          [formField]="f.text"
          [attr.aria-invalid]="errorFor(f.text) ? 'true' : null"
          [attr.aria-describedby]="errorFor(f.text) ? 'quote-text-hint quote-text-error' : 'quote-text-hint'"
        ></textarea>
        <p id="quote-text-hint" class="hint">
          {{ textMin }}–{{ textMax }} characters. {{ textLength() }} / {{ textMax }} used.
        </p>
        @if (errorFor(f.text); as message) {
          <p id="quote-text-error" class="error">{{ message }}</p>
        }
      </div>

      <!-- aria-disabled, not disabled: keeps keyboard focus (Day 14 piece 1 fix). -->
      <button type="submit" [attr.aria-disabled]="f().submitting() ? 'true' : null">
        {{ f().submitting() ? 'Saving…' : 'Save quote' }}
      </button>

      <p class="status" aria-live="polite">
        @if (savedId(); as id) {
          Quote #{{ id }} saved.
        }
      </p>

      <!-- Verification aid: the field states Signal Forms tracks. Hidden from screen readers. -->
      <p class="debug" aria-hidden="true">
        author: dirty={{ f.author().dirty() }} touched={{ f.author().touched() }} invalid={{ f.author().invalid() }}
        · text: dirty={{ f.text().dirty() }} touched={{ f.text().touched() }} invalid={{ f.text().invalid() }}
      </p>
    </form>
  `,
  styles: `
    small { font-weight: 400; color: #5b6178; font-size: 0.8rem; }
    .debug { margin: 0.75rem 0 0; font: 0.75rem/1.4 ui-monospace, monospace; color: #8a8fa6; }
  `,
})
export class QuoteFormSignal {
  private readonly quotesService = inject(QuotesService);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);

  readonly created = output<Quote>();
  readonly sessionExpired = output<void>();

  protected readonly authorMin = AUTHOR_MIN;
  protected readonly authorMax = AUTHOR_MAX;
  protected readonly textMin = TEXT_MIN;
  protected readonly textMax = TEXT_MAX;

  // The model is a plain signal; the form is a tree of field states around it.
  readonly model = signal<QuoteModel>({ ...EMPTY });

  readonly f = form(this.model, p => {
    validate(p.author, ({ value }) => trimmedLengthError(value(), 'Author', AUTHOR_MIN, AUTHOR_MAX));
    validate(p.text, ({ value }) => trimmedLengthError(value(), 'Text', TEXT_MIN, TEXT_MAX));
  });

  readonly formError = signal<string | null>(null);
  readonly savedId = signal<number | null>(null);

  // Trimmed, like the server counts it. A plain computed: the model is a signal.
  readonly textLength = computed(() => this.model().text.trim().length);

  // submit() marks every field touched, so "touched && invalid" covers both
  // "after blur" and "after a submit attempt". No extra submitAttempted flag.
  errorFor(field: FieldTree<string>): string | null {
    const state = field();
    if (!state.touched() || !state.invalid()) {
      return null;
    }
    return state.errors()[0]?.message ?? 'Invalid value.';
  }

  onSubmit(event: Event): void {
    event.preventDefault();

    // Enter or a second click while a request is in flight does nothing.
    if (this.f().submitting()) {
      return;
    }

    this.formError.set(null);
    this.savedId.set(null);

    void submit(this.f, {
      action: () => this.save(),
      onInvalid: () => this.focusFirstInvalid(),
    });
  }

  // Returned errors are attached to the field they name (fieldTree) by Signal Forms.
  private async save() {
    const { author, text } = this.model();

    try {
      const quote = await firstValueFrom(
        this.quotesService.createQuote({ author: author.trim(), text: text.trim() }),
      );
      this.savedId.set(quote.id);
      this.f().reset({ ...EMPTY });
      this.created.emit(quote);
      return undefined;
    } catch (e) {
      return this.handleError(e as HttpErrorResponse);
    }
  }

  private handleError(err: HttpErrorResponse) {
    if (err.status === 401 || err.status === 403) {
      this.sessionExpired.emit();
      this.auth.logout();
      return undefined;
    }

    const serverErrors = err.status === 400 ? err.error?.errors : null;
    if (!serverErrors) {
      this.formError.set('Could not save the quote. Try again.');
      return undefined;
    }

    // ProblemDetails keys are PascalCase ("Author", "Text"). Anything else
    // (e.g. "Quote" from the domain check) goes to the form-level message.
    const fields: Record<string, FieldTree<string>> = { author: this.f.author, text: this.f.text };
    const fieldErrors = [];
    const unmatched: string[] = [];

    for (const [key, messages] of Object.entries(serverErrors as Record<string, string[]>)) {
      const fieldTree = fields[key.toLowerCase()];
      if (fieldTree) {
        fieldErrors.push({ kind: 'server', fieldTree, message: messages.join(' ') });
      } else {
        unmatched.push(...messages);
      }
    }

    if (unmatched.length > 0) {
      this.formError.set(unmatched.join(' '));
    }
    this.focusFirstInvalid();
    return fieldErrors;
  }

  // After the next render, so the error and aria-describedby are already in the DOM.
  private focusFirstInvalid(): void {
    afterNextRender(
      () => {
        const first = [this.f.author, this.f.text].find(field => field().invalid());
        first?.().focusBoundControl();
      },
      { injector: this.injector },
    );
  }
}
```

### What Signal Forms did NOT do for me (no parity claim)

| Needed | Signal Forms 21.2 | So I wrote |
|---|---|---|
| Trimmed length rule like the API | built-in `required()` / `minLength()` don't trim | a custom `validate()` |
| `aria-invalid`, `aria-describedby` | not set by `[formField]` | manual bindings |
| Map a 400 ProblemDetails onto fields | `submit()` accepts returned errors, but parsing is yours | the `handleError` loop |
| Focus the first invalid field | `focusBoundControl()` exists, but picking *which* field is yours | `focusFirstInvalid()` |
| Block a double submit | `submitting()` exists, but no guard | the `if (submitting()) return` guard |
| A stable API | everything is `@experimental 21.x`; `[field]` was renamed `[formField]` | pinned to 21.2.28 |

### Assumptions not in the brief
- I used my own `(submit)` handler + `submit()` instead of the `[formRoot]` directive, so the double-submit
  guard runs *before* `submit()`.
- Network / 5xx errors go to a form-level signal rather than a root-level Signal Forms error.
