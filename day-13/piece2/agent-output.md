I've added the detail view, the race-safe loading and the new design, but I haven't run the build or the tests, because you run those yourself. The editor shows no errors in the changed files. The only warnings are in the `tsconfig` files and say `rootDir` must be set. Piece1 has the same warnings, so they aren't from this change.

Run these from `day-13/piece2/quotes-ui`:
```
npm test
npm start
```

**One place I didn't follow the brief: the race test.** The detail view uses `switchMap`, so selecting quote 2 cancels the request for quote 1. In the browser that request is stopped, so its answer can never arrive. Because of that, the test framework won't let a test answer a cancelled request, so the race test can't literally "answer 1 late". Instead it checks that request 1 was cancelled and that answering it fails. It then confirms the detail still shows quote 2 and nothing from quote 1. This is a stronger guarantee than ignoring a late answer, because the stale answer can't be shown at all.

Other things to know:
- **Where the selection lives:** `QuoteList.selectedId` is a `model<number | null>()` (a writable signal). `App` binds it both ways and passes it to `<app-quote-detail [quoteId]="selectedId()">`. `App` also holds the page header and the two-column layout, so the existing `app.spec.ts` still finds the "Quotes" heading.
- **`$any` removed:** the old search box used `$any($event.target)`. It now calls `onFilterInput(event: Event)` instead.
- **Small layout changes in the list:** the Previous/Next buttons are now below the list, and the "Quotes" title moved from the list to the page header.
- **White frame around the page:** the browser's default 8px page margin is still there, so there's a thin white border around the soft background. Removing it means one line in the global `styles.css`, which is outside the components. I didn't add it; tell me if you want it.
- **Possible build warning:** `ng build` may warn that a component's CSS is over 4kB. That's only a warning; the hard limit is 8kB.

## Files

### `src/app/quotes.service.ts` (changed)
```ts
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Quote } from './quote';

@Injectable({ providedIn: 'root' })
export class QuotesService {
  private readonly http = inject(HttpClient);

  getQuotes(page: number, size: number): Observable<Quote[]> {
    const params = new HttpParams().set('page', page).set('size', size);
    return this.http.get<Quote[]>('/api/quotes', { params });
  }

  getQuote(id: number): Observable<Quote> {
    return this.http.get<Quote>(`/api/quotes/${id}`);
  }
}
```

### `src/app/quote-detail.ts` (new)
```ts
import { Component, inject, input } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';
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
          <p>Something went wrong on the way. Select the quote again to retry.</p>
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

  // switchMap: every new id unsubscribes from the previous request (HttpClient
  // aborts it), so a stale response can never reach the state. Latest selection wins.
  readonly state = toSignal(
    toObservable(this.quoteId).pipe(switchMap(id => (id === null ? of(IDLE) : this.load(id)))),
    { initialValue: IDLE },
  );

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

### `src/app/quote-detail.spec.ts` (new)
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

### `src/app/quote-list.ts` (changed)
```ts
import { Component, computed, inject, model, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Quote } from './quote';
import { QuotesService } from './quotes.service';

@Component({
  selector: 'app-quote-list',
  template: `
    <section>
      <label class="search">
        <span>Filter by author</span>
        <input
          type="search"
          [value]="authorFilter()"
          (input)="onFilterInput($event)"
          placeholder="e.g. Twain"
        />
      </label>

      @if (loading()) {
        <p class="meta">Loading quotes…</p>
      } @else if (error()) {
        <p class="meta error" role="alert">{{ error() }}</p>
      } @else {
        <p class="meta">Showing {{ visibleCount() }} of {{ quotes().length }} on this page</p>
        <ul>
          @for (q of visibleQuotes(); track q.id) {
            <li>
              <button
                type="button"
                class="card"
                [class.selected]="selectedId() === q.id"
                [attr.aria-pressed]="selectedId() === q.id"
                (click)="select(q.id)"
              >
                <span class="author">{{ q.author }}</span>
                <span class="text">{{ q.text }}</span>
              </button>
            </li>
          } @empty {
            <li class="empty">
              @if (quotes().length === 0) {
                No quotes on this page.
              } @else {
                No quotes match "{{ authorFilter() }}".
              }
            </li>
          }
        </ul>
      }

      <nav class="pager" aria-label="Pages">
        <button type="button" (click)="previous()" [disabled]="page() === 1 || loading()">
          ← Previous
        </button>
        <span>Page {{ page() }}</span>
        <button type="button" (click)="next()" [disabled]="isLastPage() || loading()">
          Next →
        </button>
      </nav>
    </section>
  `,
  styles: `
    :host { display: block; }

    .search {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      font-size: 0.75rem;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #5b6178;
    }

    input {
      font: inherit;
      font-size: 1rem;
      text-transform: none;
      letter-spacing: normal;
      color: #1e2235;
      padding: 0.7rem 1rem;
      border: 1px solid #d9dceb;
      border-radius: 12px;
      background: #fff;
      transition: border-color 0.15s, box-shadow 0.15s;
    }

    input:focus {
      outline: none;
      border-color: #4f46e5;
      box-shadow: 0 0 0 4px rgba(79, 70, 229, 0.15);
    }

    .meta { margin: 1rem 0 0.75rem; font-size: 0.85rem; color: #5b6178; }

    .error { color: #c62828; }

    ul {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .card {
      display: block;
      width: 100%;
      text-align: left;
      font: inherit;
      color: inherit;
      padding: 1rem 1.25rem;
      background: #fff;
      border: 1px solid #e3e6f0;
      border-left: 4px solid transparent;
      border-radius: 12px;
      cursor: pointer;
      transition: transform 0.15s, box-shadow 0.15s, border-color 0.15s;
    }

    .card:hover {
      transform: translateY(-2px);
      box-shadow: 0 8px 20px -10px rgba(30, 34, 53, 0.25);
      border-color: #c7cbe0;
    }

    .card:focus-visible { outline: 3px solid rgba(79, 70, 229, 0.4); outline-offset: 2px; }

    .card.selected {
      background: #f5f5ff;
      border-color: #c7c4f8;
      border-left-color: #4f46e5;
      box-shadow: 0 8px 20px -12px rgba(79, 70, 229, 0.45);
    }

    .author { display: block; font-weight: 700; margin-bottom: 0.3rem; color: #1e2235; }

    .text {
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      line-height: 1.5;
      color: #4a5068;
    }

    .empty {
      padding: 2rem 1rem;
      text-align: center;
      font-style: italic;
      color: #5b6178;
      border: 1px dashed #d9dceb;
      border-radius: 12px;
    }

    .pager {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-top: 1.25rem;
      font-size: 0.9rem;
      color: #5b6178;
    }

    .pager button {
      font: inherit;
      font-weight: 600;
      padding: 0.55rem 1.1rem;
      border: 1px solid #4f46e5;
      border-radius: 10px;
      background: #4f46e5;
      color: #fff;
      cursor: pointer;
      transition: background 0.15s;
    }

    .pager button:hover:not(:disabled) { background: #4338ca; }

    .pager button:disabled {
      background: #eceef5;
      border-color: #e3e6f0;
      color: #a3a8bd;
      cursor: not-allowed;
    }
  `,
})
export class QuoteList {
  private readonly quotesService = inject(QuotesService);
  private readonly size = 10;

  /** Selected quote id; two-way bindable: [(selectedId)]. */
  readonly selectedId = model<number | null>(null);

  readonly quotes = signal<Quote[]>([]);
  readonly authorFilter = signal('');
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly visibleQuotes = computed(() => {
    const filter = this.authorFilter().trim().toLowerCase();
    const all = this.quotes();
    return filter ? all.filter(q => q.author.toLowerCase().includes(filter)) : all;
  });

  readonly visibleCount = computed(() => this.visibleQuotes().length);

  readonly isLastPage = computed(() => this.quotes().length < this.size);

  constructor() {
    this.load();
  }

  select(id: number): void {
    this.selectedId.set(id);
  }

  onFilterInput(event: Event): void {
    this.authorFilter.set((event.target as HTMLInputElement).value);
  }

  previous(): void {
    if (this.page() > 1) {
      this.page.update(p => p - 1);
      this.load();
    }
  }

  next(): void {
    this.page.update(p => p + 1);
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.quotesService.getQuotes(this.page(), this.size).subscribe({
      next: quotes => {
        this.quotes.set(quotes);
        this.loading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.quotes.set([]);
        this.error.set(`Could not load quotes (HTTP ${err.status || 'network error'}).`);
        this.loading.set(false);
      },
    });
  }
}
```

### `src/app/app.ts` (changed)
```ts
import { Component, signal } from '@angular/core';
import { QuoteDetail } from './quote-detail';
import { QuoteList } from './quote-list';

@Component({
  selector: 'app-root',
  imports: [QuoteList, QuoteDetail],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  readonly selectedId = signal<number | null>(null);
}
```

### `src/app/app.html` (changed)
```html
<header class="masthead">
  <h1>Quotes</h1>
  <p>Browse the collection and pick a quote to read it in full.</p>
</header>

<main class="layout">
  <app-quote-list [(selectedId)]="selectedId" />
  <aside class="detail">
    <app-quote-detail [quoteId]="selectedId()" />
  </aside>
</main>
```

### `src/app/app.css` (changed, was empty)
```css
:host {
  display: block;
  min-height: 100vh;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  color: #1e2235;
  background: linear-gradient(180deg, #eef2ff 0, #f7f8fb 360px) #f7f8fb;
}

.masthead,
.layout {
  max-width: 1100px;
  margin: 0 auto;
  padding-left: 1.25rem;
  padding-right: 1.25rem;
}

.masthead {
  padding-top: 2.75rem;
  padding-bottom: 1.75rem;
}

h1 {
  margin: 0;
  font-size: clamp(1.9rem, 4vw, 2.6rem);
  letter-spacing: -0.02em;
}

.masthead p {
  margin: 0.4rem 0 0;
  color: #5b6178;
}

.layout {
  display: grid;
  grid-template-columns: 1fr;
  gap: 1.75rem;
  padding-bottom: 3rem;
}

@media (min-width: 860px) {
  .layout {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
    align-items: start;
  }

  .detail {
    position: sticky;
    top: 1.5rem;
  }
}
```

I didn't change `quote.ts`, `app.spec.ts`, `app.config.ts` or anything outside `quotes-ui`.