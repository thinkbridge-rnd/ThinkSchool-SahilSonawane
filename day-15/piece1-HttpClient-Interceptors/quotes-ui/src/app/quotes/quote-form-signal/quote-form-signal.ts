import { Component, Injector, afterNextRender, computed, inject, output, signal } from '@angular/core';
import { ApiError } from '../../core/api-error';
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
    <!-- IDs are prefixed "signal-" so this form can sit on the same page as the
         reactive QuoteForm (which uses "quote-..."). Duplicate IDs would make
         label[for] and aria-describedby point at the OTHER form's elements. -->
    <form class="card" novalidate (submit)="onSubmit($event)" aria-labelledby="signal-quote-form-title">
      <h2 id="signal-quote-form-title">Add a quote <small>(Signal Forms)</small></h2>

      @if (formError(); as message) {
        <p class="form-error" role="alert">{{ message }}</p>
      }

      <div class="field">
        <label for="signal-quote-author">Author</label>
        <input
          id="signal-quote-author"
          type="text"
          autocomplete="off"
          aria-required="true"
          [formField]="f.author"
          [attr.aria-invalid]="errorFor(f.author) ? 'true' : null"
          [attr.aria-describedby]="errorFor(f.author) ? 'signal-quote-author-hint signal-quote-author-error' : 'signal-quote-author-hint'"
        />
        <p id="signal-quote-author-hint" class="hint">{{ authorMin }}–{{ authorMax }} characters.</p>
        @if (errorFor(f.author); as message) {
          <p id="signal-quote-author-error" class="error">{{ message }}</p>
        }
      </div>

      <div class="field">
        <label for="signal-quote-text">Text</label>
        <textarea
          id="signal-quote-text"
          aria-required="true"
          [formField]="f.text"
          [attr.aria-invalid]="errorFor(f.text) ? 'true' : null"
          [attr.aria-describedby]="errorFor(f.text) ? 'signal-quote-text-hint signal-quote-text-error' : 'signal-quote-text-hint'"
        ></textarea>
        <p id="signal-quote-text-hint" class="hint">
          {{ textMin }}–{{ textMax }} characters. {{ textLength() }} / {{ textMax }} used.
        </p>
        @if (errorFor(f.text); as message) {
          <p id="signal-quote-text-error" class="error">{{ message }}</p>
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
      // problemDetailsInterceptor already turned the failure into an ApiError.
      return this.handleError(e as ApiError);
    }
  }

  private handleError(err: ApiError) {
    if (err.status === 401 || err.status === 403) {
      this.sessionExpired.emit();
      this.auth.logout();
      return undefined;
    }

    if (err.status !== 400 || Object.keys(err.fieldErrors).length === 0) {
      this.formError.set('Could not save the quote. Try again.');
      return undefined;
    }

    // ProblemDetails keys are PascalCase ("Author", "Text"). Anything else
    // (e.g. "Quote" from the domain check) goes to the form-level message.
    // Partial: a server key with no matching field ("Quote") returns undefined.
    const fields: Partial<Record<string, FieldTree<string>>> = { author: this.f.author, text: this.f.text };
    const fieldErrors = [];
    const unmatched: string[] = [];

    // Empty arrays are skipped: my API also sends valid keys as [] (contract test 3).
    for (const [key, messages] of Object.entries(err.fieldErrors)) {
      if (messages.length === 0) {
        continue;
      }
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
