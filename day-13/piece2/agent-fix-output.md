The error message now reads "Something went wrong on the way. You can try loading it again." The new test does what you specified: select 1, answer 500, click "Try again", expect a new GET `/api/quotes/1`, answer 200, then check the quote text is shown. All the earlier tests are unchanged. The editor's "Subject/merge is declared but never read" hints are left over from partway through the edit; both are used in the final file.

### `src/app/quote-detail.ts`
```ts
import { Component, inject, input } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Observable, Subject, catchError, map, merge, of, startWith, switchMap } from 'rxjs';
import { Quote } from './quote';
import { QuotesService } from './quotes.service';

export type DetailState =
  | { status: 'idle' }
  | { status: 'loading'; id: number }
  | { status: 'loaded'; quote: Quote }
  | { status: 'not-found'; id: number }
  | { status: 'error'; id: number; httpStatus: number };

const IDLE: DetailState = { status: 'idle' };

@Component({
  selector: 'app-quote-detail',
  template: `
    @let s = state();
    <article class="card" [attr.aria-busy]="s.status === 'loading'" aria-live="polite">
      @if (s.status === 'idle') {
        <div class="message">
          <span class="icon" aria-hidden="true">&ldquo;</span>
          <h2>Select a quote</h2>
          <p>Pick any quote from the list to read it here.</p>
        </div>
      } @else if (s.status === 'loading') {
        <div class="skeleton" aria-hidden="true">
          <span class="bar w90"></span>
          <span class="bar w75"></span>
          <span class="bar w60"></span>
          <span class="bar w30 author"></span>
        </div>
        <span class="sr-only">Loading quote #{{ s.id }}…</span>
      } @else if (s.status === 'loaded') {
        <blockquote>
          <p class="text">{{ s.quote.text }}</p>
          <footer>
            <span class="author">{{ s.quote.author }}</span>
            <span class="id">#{{ s.quote.id }}</span>
          </footer>
        </blockquote>
      } @else if (s.status === 'not-found') {
        <div class="message">
          <span class="icon" aria-hidden="true">?</span>
          <h2>Quote not found</h2>
          <p>Quote #{{ s.id }} doesn't exist any more. Try another one.</p>
        </div>
      } @else {
        <div class="message error" role="alert">
          <span class="icon" aria-hidden="true">!</span>
          <h2>Could not load the quote (HTTP {{ s.httpStatus || 'network error' }})</h2>
          <p>Something went wrong on the way. You can try loading it again.</p>
          <button type="button" class="retry" (click)="retry()">Try again</button>
        </div>
      }
    </article>
  `,
  styles: `
    :host { display: block; }

    .card {
      background: #fff;
      border: 1px solid #e3e6f0;
      border-radius: 16px;
      padding: 2rem;
      min-height: 220px;
      box-shadow: 0 10px 30px -12px rgba(30, 34, 53, 0.18);
    }

    blockquote { margin: 0; }

    .text {
      margin: 0 0 1.5rem;
      font-size: 1.35rem;
      line-height: 1.6;
      color: #1e2235;
    }

    .text::before {
      content: '\\201C';
      display: block;
      font: 700 3.5rem/1 Georgia, serif;
      color: #4f46e5;
      margin-bottom: 0.25rem;
    }

    footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
      padding-top: 1rem;
      border-top: 1px solid #eef0f6;
    }

    .author { font-weight: 700; color: #1e2235; }

    .id {
      font-size: 0.8rem;
      color: #4f46e5;
      background: #eef2ff;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
    }

    .message { text-align: center; padding: 1.5rem 0.5rem; color: #5b6178; }

    .message h2 { margin: 0.75rem 0 0.35rem; font-size: 1.15rem; color: #1e2235; }

    .message p { margin: 0; font-size: 0.95rem; }

    .icon {
      display: inline-grid;
      place-items: center;
      width: 3rem;
      height: 3rem;
      border-radius: 50%;
      background: #eef2ff;
      color: #4f46e5;
      font: 700 1.6rem/1 Georgia, serif;
    }

    .error .icon { background: #fdecec; color: #c62828; }

    .error h2 { color: #c62828; }

    .retry {
      margin-top: 1.25rem;
      font: inherit;
      font-weight: 600;
      padding: 0.55rem 1.25rem;
      border: 1px solid #4f46e5;
      border-radius: 10px;
      background: #4f46e5;
      color: #fff;
      cursor: pointer;
      transition: background 0.15s;
    }

    .retry:hover { background: #4338ca; }

    .retry:focus-visible { outline: 3px solid rgba(79, 70, 229, 0.4); outline-offset: 2px; }

    .skeleton { display: flex; flex-direction: column; gap: 0.75rem; }

    .bar {
      display: block;
      height: 1rem;
      border-radius: 6px;
      background: linear-gradient(90deg, #eef0f6 25%, #f7f8fb 50%, #eef0f6 75%);
      background-size: 200% 100%;
      animation: shimmer 1.2s infinite linear;
    }

    .bar.author { margin-top: 1rem; }
    .w90 { width: 90%; }
    .w75 { width: 75%; }
    .w60 { width: 60%; }
    .w30 { width: 30%; }

    @keyframes shimmer {
      from { background-position: 200% 0; }
      to { background-position: -200% 0; }
    }

    @media (prefers-reduced-motion: reduce) {
      .bar { animation: none; }
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class QuoteDetail {
  private readonly quotesService = inject(QuotesService);

  readonly quoteId = input<number | null>(null);

  // Re-selecting the same id does not notify (signals skip equal values), so a
  // retry gets its own trigger that re-reads the current id.
  private readonly retry$ = new Subject<void>();

  // switchMap: every new id (or retry) unsubscribes from the previous request
  // (HttpClient aborts it), so a stale response can never reach the state.
  // Latest selection wins.
  readonly state = toSignal(
    merge(toObservable(this.quoteId), this.retry$.pipe(map(() => this.quoteId()))).pipe(
      switchMap(id => (id === null ? of(IDLE) : this.load(id))),
    ),
    { initialValue: IDLE },
  );

  retry(): void {
    this.retry$.next();
  }

  private load(id: number): Observable<DetailState> {
    const loading: DetailState = { status: 'loading', id };
    return this.quotesService.getQuote(id).pipe(
      map((quote): DetailState => ({ status: 'loaded', quote })),
      catchError((err: HttpErrorResponse) => of(this.toFailure(id, err))),
      startWith(loading),
    );
  }

  private toFailure(id: number, err: HttpErrorResponse): DetailState {
    return err.status === 404
      ? { status: 'not-found', id }
      : { status: 'error', id, httpStatus: err.status };
  }
}
```

### `src/app/quote-detail.spec.ts`
```ts
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Quote } from './quote';
import { QuoteDetail } from './quote-detail';

const quote1: Quote = { id: 1, author: 'Mark Twain', text: 'Quote number one.', ownerId: 'u1' };
const quote2: Quote = { id: 2, author: 'Ada Lovelace', text: 'Quote number two.', ownerId: 'u2' };

describe('QuoteDetail', () => {
  let fixture: ComponentFixture<QuoteDetail>;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [QuoteDetail],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(QuoteDetail);
    http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();
  });

  afterEach(() => {
    http.verify();
  });

  async function select(id: number | null): Promise<void> {
    fixture.componentRef.setInput('quoteId', id);
    await fixture.whenStable();
  }

  function text(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  it('asks the user to select a quote when nothing is selected', () => {
    expect(text()).toContain('Select a quote');
  });

  it('shows the quote on 200', async () => {
    await select(1);
    expect(text()).toContain('Loading quote #1');

    http.expectOne('/api/quotes/1').flush(quote1);
    await fixture.whenStable();

    expect(text()).toContain('Mark Twain');
    expect(text()).toContain('Quote number one.');
    expect(text()).toContain('#1');
  });

  it('shows "Quote not found" on 404', async () => {
    await select(99);

    http.expectOne('/api/quotes/99').flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();

    expect(text()).toContain('Quote not found');
  });

  it('shows the HTTP status on other errors', async () => {
    await select(1);

    http.expectOne('/api/quotes/1').flush(null, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(text()).toContain('Could not load the quote (HTTP 500)');
  });

  it('"Try again" after an error sends a new request and shows the quote', async () => {
    await select(1);
    http.expectOne('/api/quotes/1').flush(null, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    expect(text()).toContain('Could not load the quote (HTTP 500)');

    const button = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find(b => b.textContent?.includes('Try again'));
    expect(button).toBeDefined();
    button?.click();
    await fixture.whenStable();

    http.expectOne('/api/quotes/1').flush(quote1);
    await fixture.whenStable();

    expect(text()).toContain('Quote number one.');
    expect(text()).not.toContain('Could not load the quote');
  });

  it('race: the latest selection wins even if an older response arrives late', async () => {
    await select(1);
    const req1 = http.expectOne('/api/quotes/1');

    await select(2);
    const req2 = http.expectOne('/api/quotes/2');

    // switchMap dropped the stale request the moment 2 was selected.
    expect(req1.cancelled).toBe(true);

    req2.flush(quote2);
    await fixture.whenStable();
    expect(text()).toContain('Quote number two.');

    // Answer 1 late: there is no subscriber left, so it cannot reach the view.
    expect(() => req1.flush(quote1)).toThrow();
    await fixture.whenStable();

    expect(text()).toContain('Ada Lovelace');
    expect(text()).toContain('Quote number two.');
    expect(text()).not.toContain('Quote number one.');
  });
});
```