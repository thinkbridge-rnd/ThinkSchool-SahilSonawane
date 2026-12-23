import { Component, computed, inject, model, signal } from '@angular/core';
import { ApiError } from '../../core/api-error';
import { Quote } from '../quote';
import { QuotesService } from '../quotes.service';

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
      // problemDetailsInterceptor already turned the failure into an ApiError
      // with a friendly message, e.g. "Size must be between 1 and 100."
      error: (err: ApiError) => {
        this.quotes.set([]);
        this.error.set(`Could not load quotes. ${err.message}`);
        this.loading.set(false);
      },
    });
  }
}
