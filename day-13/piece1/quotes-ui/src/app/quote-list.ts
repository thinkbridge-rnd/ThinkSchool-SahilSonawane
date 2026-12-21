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
