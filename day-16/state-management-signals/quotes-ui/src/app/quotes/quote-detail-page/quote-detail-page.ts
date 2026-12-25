import { Component, computed, input,inject } from '@angular/core';
import { QuoteDetail } from '../quote-detail/quote-detail';
import {Router, RouterLink} from '@angular/router';

// The API's GET /api/quotes/{id:int}: a C# int, so a real quote id is 1..2147483647.
const MAX_QUOTE_ID = 2_147_483_647;

/** "5" → 5. Anything that isn't a whole number in 1..int.MaxValue → null. */
export function parseQuoteId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const id = Number(raw);
  return id >= 1 && id <= MAX_QUOTE_ID ? id : null;
}

@Component({
  selector: 'app-quote-detail-page',
  imports: [RouterLink, QuoteDetail],
  templateUrl: './quote-detail-page.html',
  styleUrl: './quote-detail-page.css',
})
export class QuoteDetailPage {
  /** The :id route param, bound by withComponentInputBinding(). Always a string. */
  readonly id = input.required<string>();

  readonly quoteId = computed(() => parseQuoteId(this.id()));

  private readonly router = inject(Router);

  onDeleted(): void {
    this.router.navigate(['/quotes']);
  }

  onSessionExpired(): void {
    // QuoteDetail has already called auth.logout().
    this.router.navigate(['/login'], {
      queryParams: { expired: 1, returnUrl: `/quotes/${this.id()}` },
    });
  }
}
