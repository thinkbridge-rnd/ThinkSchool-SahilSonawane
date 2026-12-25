import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { QuotesStore } from '../quotes.store';

@Component({
  selector: 'app-quote-list',
  imports: [RouterLink],
  templateUrl: './quote-list.html',
  styleUrl: './quote-list.css',
})
export class QuoteList {
  private readonly store = inject(QuotesStore);

  /**
   * Current page, owned by the URL (/quotes?page=2) through QuoteListPage.
   * The page's DATA lives in QuotesStore, so it survives this component being destroyed.
   */
  readonly page = input(1);
  readonly pageChange = output<number>();

  // Server state: read-only, from the store.
  readonly quotes = this.store.quotes;
  readonly loading = this.store.loading;
  readonly error = this.store.error;
  readonly isLastPage = this.store.isLastPage;

  // UI state for this component only: stays here.
  readonly authorFilter = signal('');

  readonly visibleQuotes = computed(() => {
    const filter = this.authorFilter().trim().toLowerCase();
    const all = this.quotes();
    return filter ? all.filter(q => q.author.toLowerCase().includes(filter)) : all;
  });

  readonly visibleCount = computed(() => this.visibleQuotes().length);

  constructor() {
    // Ask the store for the page whenever the page input changes. The store skips
    // the request if it already has that page (e.g. Back from a quote).
    effect(() => {
      const page = this.page();
      untracked(() => this.store.loadPage(page));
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
}
