import { Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { Quote } from '../quote';
import { QuoteForm } from '../quote-form/quote-form';
import { QuoteList } from '../quote-list/quote-list';

/** ?page=2 → 2. Missing or not a whole number ≥ 1 (abc, 0, -1) → 1. */
export function parsePage(raw: string | undefined): number {
  return raw && /^\d+$/.test(raw) && Number(raw) >= 1 ? Number(raw) : 1;
}

@Component({
  selector: 'app-quote-list-page',
  imports: [QuoteForm, QuoteList],
  templateUrl: './quote-list-page.html',
  styleUrl: './quote-list-page.css',
})
export class QuoteListPage {
  private readonly router = inject(Router);

  // The list page lives in the URL, like the API's own GET /api/quotes?page=N:
  // Back from a quote, a refresh, or a shared link all keep the page.
  // Bound from the query string by withComponentInputBinding().
  readonly page = input<string>();
  readonly pageNumber = computed(() => parsePage(this.page()));

  onPageChange(page: number): void {
    // A new history entry per page, so browser Back also steps back through pages.
    this.router.navigate(['/quotes'], { queryParams: { page } });
  }

  onCreated(quote: Quote): void {
    this.router.navigate(['/quotes', quote.id]);
  }

  onSessionExpired(): void {
    // The form has already called auth.logout().
    this.router.navigate(['/login'], { queryParams: { expired: 1, returnUrl: '/quotes' } });
  }
}
