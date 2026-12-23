import { Component, ElementRef, Injector, afterNextRender, inject, output, signal } from '@angular/core';
import { ApiError } from '../../core/api-error';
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
      <h2 id="quote-form-title">Add a quote <small>(Reactive Forms)</small></h2>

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

      <!-- aria-disabled, not disabled: a disabled button loses keyboard focus
           (Tab then restarts at the top of the page). submit() ignores clicks
           while saving, so there is still no double submit. -->
      <button type="submit" [attr.aria-disabled]="state() === 'submitting' ? 'true' : null">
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
      error: (err: ApiError) => this.handleError(err),
    });
  }

  // err is already an ApiError (problemDetailsInterceptor): no body parsing here.
  private handleError(err: ApiError): void {
    if (err.status === 401 || err.status === 403) {
      this.state.set('idle');
      this.sessionExpired.emit();
      this.auth.logout();
      return;
    }

    this.state.set('error');

    if (err.status !== 400 || Object.keys(err.fieldErrors).length === 0) {
      this.formError.set('Could not save the quote. Try again.');
      return;
    }

    // ProblemDetails keys are PascalCase ("Author", "Text"). Anything that is
    // not a field (e.g. "Quote" from the domain check) goes to the form level.
    // Empty arrays are skipped: my API also sends valid keys as [] (contract test 3).
    const unmatched: string[] = [];
    for (const [key, messages] of Object.entries(err.fieldErrors)) {
      if (messages.length === 0) {
        continue;
      }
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
