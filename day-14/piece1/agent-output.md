# Day 14: Brief + agent's first output

## 1. The brief I gave the agent

```markdown
# Brief: Create-quote form + minimal login (Angular 21, zoneless)

## Context
- App: `day-14/piece1/quotes-ui` (copied from Day 13). Angular 21, standalone components, **zoneless**, signals, Vitest + jsdom.
- Existing files: `quote.ts` (`Quote { id: number; author: string; text: string; ownerId: string }`), `quotes.service.ts` (`getQuotes`, `getQuote`), `quote-list.ts`, `quote-detail.ts`, `app.ts/html/css`.
- Backend: my Week-1 API `day-5/piece6/QuotesApi` on `http://localhost:5115`. The dev server proxies `/api` to it (`proxy.conf.json`), so use **relative URLs** (`/api/...`). No CORS setup.
- Keep it small: no new libraries, no router, no NgRx, no refresh-token flow, no registration.

## Real API contract (do not invent fields)

### POST /api/auth/login (anonymous)
- Body: `{ "email": string, "password": string }`
- 200: `{ "access_token": string, "refresh_token": string, "expires_in": number }`
- 401: bad email or password (empty body)

### POST /api/quotes (requires `Authorization: Bearer <access_token>` with scope `quotes.write`)
- Body: `{ "author": string, "text": string }`. **Only these two fields.** `ownerId` comes from the token; never send it.
- Server rules, checked on **trimmed** values:
  - `author`: required, not whitespace-only, **2–100** characters after trim
  - `text`: required, not whitespace-only, **5–1000** characters after trim
- 200 (**not 201**): `{ "id": number, "author": string, "text": string, "ownerId": string }`
- 400: ProblemDetails `{ "title": "Quote validation failed.", "errors": { "Author": ["..."], "Text": ["..."] } }`. Keys are **PascalCase**. A domain failure may come under the key `"Quote"`.
- 401: no or expired token. 403: token without `quotes.write`.

## What to build

### 1. `auth.service.ts`: `AuthService` (providedIn: 'root')
- `token` signal (`string | null`), **memory only** (no localStorage).
- `isLoggedIn` computed.
- `login(email, password): Observable<void>`: calls the login endpoint and stores `access_token`.
- `logout()`: clears the token.

### 2. `auth.interceptor.ts`: functional `HttpInterceptorFn`
- Adds `Authorization: Bearer <token>` when a token exists.
- Register it in `app.config.ts` with `provideHttpClient(withInterceptors([...]))`.

### 3. `quotes.service.ts`
- Add `createQuote(body: { author: string; text: string }): Observable<Quote>`.

### 4. `login-form.ts`: `LoginForm` component
- Typed Reactive Forms (`nonNullable`): `email` (required, email), `password` (required).
- States: idle, submitting (button disabled, no double submit), 401 ("Email or password is wrong."), other errors ("Could not reach the server. Try again.").

### 5. `quote-form.ts`: `QuoteForm` component (the main piece)
- Typed Reactive Forms (`nonNullable`): `author`, `text` (`<textarea>`).
- **Client validators must match the server exactly.** Use a custom `trimmedLength(min, max)` validator that rejects whitespace-only input and checks the trimmed length. Do not rely on `Validators.minLength` alone, because it does not trim.
- Send **trimmed** values.
- Character counter for `text` (`n / 1000`).
- One submit-state signal: `'idle' | 'submitting' | 'success' | 'error'`.
  - **Submitting:** button disabled, label "Saving…", a second click sends no second request.
  - **Success:** "Quote #<id> saved." message, then reset the form. Emit an `output()` `created` with the `Quote`.
  - **400:** map `errors.Author` to the `author` control and `errors.Text` to the `text` control (as a `server` error). Show any unknown key (e.g. `"Quote"`) or the `title` as a form-level error.
  - **401/403:** call `auth.logout()` and emit `sessionExpired`. App shows the login form with "Your session expired. Please log in again."
  - **0 / 5xx:** form-level "Could not save the quote. Try again." Keep the entered values.
- Errors show after the field is touched or after a submit attempt, not while the form is still pristine.

### 6. `App`
- Use `@if` instead of the router. Logged out: show `LoginForm` (plus the session-expired message if set). Logged in: show a Logout button, `QuoteForm`, and the existing list + detail.

## Accessibility (both forms)
- Every input has a visible `<label for>`.
- Each field has a hint (e.g. "2–100 characters") and an error element, each with a stable `id`. The input's `aria-describedby` points to the hint **and** the error, and the error element exists in the DOM only while there is an error.
- `aria-invalid="true"` on invalid fields once shown.
- Form-level error in `role="alert"`. Success and status messages in `aria-live="polite"`.
- On a failed submit (client or 400), **move focus to the first invalid field**.
- Fully usable by keyboard: logical tab order, Enter submits, visible focus outline. No click-only handlers on non-buttons.
- Use a real `<button type="submit">`. Use `[disabled]` only while submitting.

## Tests (Vitest, `HttpTestingController`)
- Login 200 stores the token. Login 401 shows the error.
- The interceptor adds the Bearer header when logged in and none when logged out.
- QuoteForm:
  - empty submit sends no request and focuses `author`
  - whitespace-only author is invalid
  - author of 101 characters and text of 1001 characters are invalid
  - valid submit POSTs exactly `{ author, text }` (trimmed)
  - 200 shows success and resets
  - 400 `{ errors: { Author: [...] } }` puts the message on the author field
  - unknown 400 key shows the form-level error
  - 500 keeps the values and shows the form-level error
  - 401 logs out and emits `sessionExpired`
  - a double click while submitting sends one request

## Output
- New/changed files in full: `auth.service.ts`, `auth.interceptor.ts`, `app.config.ts`, `quotes.service.ts`, `login-form.ts`, `quote-form.ts`, `app.ts/html/css`, and the spec files.
- A short list of any assumption you made that is **not** stated in this brief.
```

## 2. The agent's first output: the form component + template

Files produced: `auth.service.ts`, `auth.interceptor.ts` (+spec), `login-form.ts` (+spec),
`quote-form.ts` (+spec), `trimmed-length.validator.ts`, `form.css`, and changes to
`quote.ts`, `quotes.service.ts`, `app.config.ts`, `app.ts/html/css`, `app.spec.ts`.
First test run: **25 passed**.

The code below is the first output. The only change since is the import paths: I later
moved the files into `auth/`, `quotes/` and `shared/` folders. The bug I caught is the
`<button type="submit" [disabled]=...>` line (see `agent-fix-output.md`).

### `quotes/quote-form/trimmed-length.validator.ts`

```ts
import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

// Same rule as the API's CreateQuoteRequestValidator: whitespace-only is
// empty, and the length is checked AFTER trimming. Validators.minLength /
// maxLength alone would accept "   " and count leading/trailing spaces.
export function trimmedLength(min: number, max: number): ValidatorFn {
  return (control: AbstractControl<string>): ValidationErrors | null => {
    const length = (control.value ?? '').trim().length;

    if (length === 0) {
      return { required: true };
    }

    if (length < min || length > max) {
      return { trimmedLength: { min, max, actual: length } };
    }

    return null;
  };
}
```

### `quotes/quote-form/quote-form.ts`

```ts
import { Component, ElementRef, Injector, afterNextRender, inject, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { map } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { Quote } from '../quote';
import { QuotesService } from '../quotes.service';
import { trimmedLength } from './trimmed-length.validator';

// Must match CreateQuoteRequestValidator in day-5/piece6/QuotesApi.
export const AUTHOR_MIN = 2;
export const AUTHOR_MAX = 100;
export const TEXT_MIN = 5;
export const TEXT_MAX = 1000;

type FieldName = 'author' | 'text';
type SubmitState = 'idle' | 'submitting' | 'success' | 'error';

const FIELDS: { name: FieldName; label: string; min: number; max: number }[] = [
  { name: 'author', label: 'Author', min: AUTHOR_MIN, max: AUTHOR_MAX },
  { name: 'text', label: 'Text', min: TEXT_MIN, max: TEXT_MAX },
];

@Component({
  selector: 'app-quote-form',
  imports: [ReactiveFormsModule],
  styleUrl: '../../shared/form.css',
  template: `
    <form class="card" [formGroup]="form" (ngSubmit)="submit()" aria-labelledby="quote-form-title">
      <h2 id="quote-form-title">Add a quote</h2>

      @if (formError(); as message) {
        <p class="form-error" role="alert">{{ message }}</p>
      }

      <div class="field">
        <label for="quote-author">Author</label>
        <input
          id="quote-author"
          type="text"
          formControlName="author"
          autocomplete="off"
          [attr.aria-invalid]="errorFor('author') ? 'true' : null"
          [attr.aria-describedby]="describedBy('author')"
        />
        <p id="quote-author-hint" class="hint">{{ authorMin }}–{{ authorMax }} characters.</p>
        @if (errorFor('author'); as message) {
          <p id="quote-author-error" class="error">{{ message }}</p>
        }
      </div>

      <div class="field">
        <label for="quote-text">Text</label>
        <textarea
          id="quote-text"
          formControlName="text"
          [attr.aria-invalid]="errorFor('text') ? 'true' : null"
          [attr.aria-describedby]="describedBy('text')"
        ></textarea>
        <p id="quote-text-hint" class="hint">
          {{ textMin }}–{{ textMax }} characters. {{ textLength() }} / {{ textMax }} used.
        </p>
        @if (errorFor('text'); as message) {
          <p id="quote-text-error" class="error">{{ message }}</p>
        }
      </div>

      <button type="submit" [disabled]="state() === 'submitting'">
        {{ state() === 'submitting' ? 'Saving…' : 'Save quote' }}
      </button>

      <!-- Always in the DOM so screen readers pick up the change. -->
      <p class="status" aria-live="polite">
        @if (savedId(); as id) {
          Quote #{{ id }} saved.
        }
      </p>
    </form>
  `,
})
export class QuoteForm {
  private readonly quotesService = inject(QuotesService);
  private readonly auth = inject(AuthService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly created = output<Quote>();
  readonly sessionExpired = output<void>();

  protected readonly authorMin = AUTHOR_MIN;
  protected readonly authorMax = AUTHOR_MAX;
  protected readonly textMin = TEXT_MIN;
  protected readonly textMax = TEXT_MAX;

  readonly form = new FormGroup({
    author: new FormControl('', {
      nonNullable: true,
      validators: [trimmedLength(AUTHOR_MIN, AUTHOR_MAX)],
    }),
    text: new FormControl('', {
      nonNullable: true,
      validators: [trimmedLength(TEXT_MIN, TEXT_MAX)],
    }),
  });

  readonly state = signal<SubmitState>('idle');
  readonly formError = signal<string | null>(null);
  readonly savedId = signal<number | null>(null);

  // Show errors after blur (touched) or after a submit attempt, not while pristine.
  private readonly submitAttempted = signal(false);

  // Trimmed, like the server counts it.
  readonly textLength = toSignal(
    this.form.controls.text.valueChanges.pipe(map(value => value.trim().length)),
    { initialValue: 0 },
  );

  errorFor(name: FieldName): string | null {
    const control = this.form.controls[name];
    if (!control.invalid || !(control.touched || this.submitAttempted())) {
      return null;
    }

    const field = FIELDS.find(f => f.name === name)!;
    const errors = control.errors ?? {};

    if (errors['server']) return errors['server'];
    if (errors['required']) return `${field.label} is required.`;
    return `${field.label} must be between ${field.min} and ${field.max} characters.`;
  }

  describedBy(name: FieldName): string {
    const hint = `quote-${name}-hint`;
    return this.errorFor(name) ? `${hint} quote-${name}-error` : hint;
  }

  submit(): void {
    // Enter or a second click while a request is in flight does nothing.
    if (this.state() === 'submitting') {
      return;
    }

    this.submitAttempted.set(true);
    this.formError.set(null);
    this.savedId.set(null);

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.focusFirstInvalid();
      return;
    }

    const { author, text } = this.form.getRawValue();
    this.state.set('submitting');

    this.quotesService.createQuote({ author: author.trim(), text: text.trim() }).subscribe({
      next: quote => {
        this.state.set('success');
        this.savedId.set(quote.id);
        this.submitAttempted.set(false);
        this.form.reset();
        this.created.emit(quote);
      },
      error: (err: HttpErrorResponse) => this.handleError(err),
    });
  }

  private handleError(err: HttpErrorResponse): void {
    if (err.status === 401 || err.status === 403) {
      this.state.set('idle');
      this.sessionExpired.emit();
      this.auth.logout();
      return;
    }

    this.state.set('error');

    const serverErrors = err.status === 400 ? err.error?.errors : null;
    if (!serverErrors) {
      this.formError.set('Could not save the quote. Try again.');
      return;
    }

    // ProblemDetails keys are PascalCase ("Author", "Text"). Anything that is
    // not a field (e.g. "Quote" from the domain check) goes to the form level.
    const unmatched: string[] = [];
    for (const [key, messages] of Object.entries(serverErrors as Record<string, string[]>)) {
      const field = FIELDS.find(f => f.name === key.toLowerCase());
      if (field) {
        this.form.controls[field.name].setErrors({ server: messages.join(' ') });
      } else {
        unmatched.push(...messages);
      }
    }

    if (unmatched.length > 0) {
      this.formError.set(unmatched.join(' '));
    }
    this.focusFirstInvalid();
  }

  // Focus after the next render, so the error text and aria-describedby are
  // already in the DOM when the screen reader announces the field.
  private focusFirstInvalid(): void {
    const first = FIELDS.find(f => this.form.controls[f.name].invalid);
    if (!first) {
      return;
    }

    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`#quote-${first.name}`)?.focus(),
      { injector: this.injector },
    );
  }
}
```

### Assumptions the agent made that the brief did not state

- After a save, the app selects the new quote so it shows in the detail panel (`(created)` → `selectedId`).
- The character counter shows the **trimmed** length, the same way the server counts it.
- The login form trims the email but not the password.
