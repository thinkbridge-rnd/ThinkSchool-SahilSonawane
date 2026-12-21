I've made all three fixes. I haven't run the tests; to check them, run `npm test` in `day-13/piece1/quotes-ui`.

- **Empty states:** the `@empty` block now shows "No quotes on this page." when the API returned `[]`. When there are quotes but the filter matches none, it shows `No quotes match "<filter>".` instead.
- **Next button:** it's disabled on the last page, meaning any page with fewer than 10 quotes. It's also still disabled while loading.
- **Test file:** it now provides `provideHttpClient()` and `provideHttpClientTesting()`, and checks that the `h1` says "Quotes".

### [src/app/quote-list.ts](day-13/piece1/quotes-ui/src/app/quote-list.ts)
```ts
import { Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Quote } from './quote';
import { QuotesService } from './quotes.service';

@Component({
  selector: 'app-quote-list',
  template: `
    <section>
      <h1>Quotes</h1>

      <label>
        Filter by author:
        <input
          type="text"
          [value]="authorFilter()"
          (input)="authorFilter.set($any($event.target).value)"
          placeholder="e.g. Twain"
        />
      </label>

      <div class="pager">
        <button type="button" (click)="previous()" [disabled]="page() === 1 || loading()">
          Previous
        </button>
        <span>Page {{ page() }}</span>
        <button type="button" (click)="next()" [disabled]="isLastPage() || loading()">Next</button>
      </div>

      @if (loading()) {
        <p>Loading...</p>
      } @else if (error()) {
        <p class="error">{{ error() }}</p>
      } @else {
        <p>Showing {{ visibleCount() }} of {{ quotes().length }} on this page</p>
        <ul>
          @for (q of visibleQuotes(); track q.id) {
            <li>
              <strong>{{ q.author }}</strong>{{ q.text }}
            </li>
          } @empty {
            @if (quotes().length === 0) {
              <li>No quotes on this page.</li>
            } @else {
              <li>No quotes match "{{ authorFilter() }}".</li>
            }
          }
        </ul>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      color: #1f2328;
    }

    section {
      max-width: 720px;
      margin: 2rem auto;
      padding: 0 1rem;
    }

    h1 {
      font-size: 1.75rem;
      margin: 0 0 1.25rem;
    }

    label {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      font-size: 0.9rem;
      color: #57606a;
    }

    input {
      font: inherit;
      color: #1f2328;
      padding: 0.5rem 0.75rem;
      border: 1px solid #d0d7de;
      border-radius: 6px;
    }

    input:focus {
      outline: none;
      border-color: #0969da;
      box-shadow: 0 0 0 3px rgba(9, 105, 218, 0.2);
    }

    .pager {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      margin: 1rem 0;
    }

    button {
      font: inherit;
      padding: 0.45rem 1rem;
      border: 1px solid #d0d7de;
      border-radius: 6px;
      background: #f6f8fa;
      color: #1f2328;
      cursor: pointer;
    }

    button:hover:not(:disabled) {
      background: #eaeef2;
    }

    button:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    p {
      color: #57606a;
      font-size: 0.9rem;
    }

    ul {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    li {
      padding: 1rem 1.25rem;
      border: 1px solid #d0d7de;
      border-radius: 8px;
      background: #fff;
      line-height: 1.5;
    }

    li strong {
      display: block;
      margin-bottom: 0.25rem;
    }

    li:not(:has(strong)) {
      color: #57606a;
      font-style: italic;
      text-align: center;
    }

    .error {
      color: #b00020;
    }
  `,
})
export class QuoteList {
  private readonly quotesService = inject(QuotesService);
  private readonly size = 10;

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

### [src/app/app.spec.ts](day-13/piece1/quotes-ui/src/app/app.spec.ts)
```ts
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    TestBed.inject(HttpTestingController)
      .expectOne(req => req.url === '/api/quotes')
      .flush([]);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render the "Quotes" heading', async () => {
    const fixture = TestBed.createComponent(App);
    TestBed.inject(HttpTestingController)
      .expectOne(req => req.url === '/api/quotes')
      .flush([]);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Quotes');
  });
});
```

**Things to know:**
- **Page size is back to 10:** your copy of `quote-list.ts` has `size = 10` again, not the 100 from earlier, so I left it at 10.
- **Exact multiples of 10:** if your total is an exact multiple of 10, say 30 quotes, page 3 is full and Next stays enabled. Clicking it gives an empty page with "No quotes on this page." The API returns no total count, so the UI can't tell any sooner.
- **After an error:** a failed request clears the list, so the page counts as the last page and Next is disabled. Previous still works.
- **The tests answer the API call:** `QuoteList` requests quotes as soon as it's created. Each test answers that request with `[]`, and `verify()` checks that no other requests were left unanswered. That way the test doesn't wait on a request that never finishes.