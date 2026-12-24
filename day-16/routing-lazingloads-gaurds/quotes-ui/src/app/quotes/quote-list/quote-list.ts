import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ApiError } from '../../core/api-error';
import { Quote } from '../quote';
import { QuotesService } from '../quotes.service';

@Component({
  selector: 'app-quote-list',
  imports: [RouterLink],
  templateUrl: './quote-list.html',
  styleUrl: './quote-list.css',
})
export class QuoteList {
  private readonly quotesService = inject(QuotesService);
  private readonly size = 10;

  /**
   * Current page, owned by the URL (/quotes?page=2) through QuoteListPage. It
   * used to be a signal here, which reset to 1 every time the router recreated
   * this component (open a quote → Back).
   */
  readonly page = input(1);
  readonly pageChange = output<number>();

  readonly quotes = signal<Quote[]>([]);
  readonly authorFilter = signal('');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly visibleQuotes = computed(() => {
    const filter = this.authorFilter().trim().toLowerCase();
    const all = this.quotes();
    return filter ? all.filter(q => q.author.toLowerCase().includes(filter)) : all;
  });

  readonly visibleCount = computed(() => this.visibleQuotes().length);

  readonly isLastPage = computed(() => this.quotes().length < this.size);

  private request?: Subscription;

  constructor() {
    // Load whenever the page input changes (first render, Next/Previous, Back/Forward).
    effect(() => {
      const page = this.page();
      untracked(() => this.load(page));
    });
  }

  onFilterInput(event: Event): void {
    this.authorFilter.set((event.target as HTMLInputElement).value);
  }

  // The buttons only ask for a new page; the parent puts it in the URL, and the
  // new page comes back in through the `page` input.
  previous(): void {
    if (this.page() > 1) {
      this.pageChange.emit(this.page() - 1);
    }
  }

  next(): void {
    this.pageChange.emit(this.page() + 1);
  }

  private load(page: number): void {
    // Quick Back/Forward: drop the previous request so a late answer can't overwrite this page.
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.quotesService.getQuotes(page, this.size).subscribe({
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
