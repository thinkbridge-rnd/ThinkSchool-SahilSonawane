import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, Subscription, of, tap } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { ApiError } from '../core/api-error';
import { CreateQuoteRequest, Quote } from './quote';
import { QuotesService } from './quotes.service';

export const PAGE_SIZE = 10;

interface QuotesState {
  page: number | null; // the page this state is for; null = nothing loaded (or invalidated)
  quotes: Quote[];
  loading: boolean;
  error: string | null;
}

const INITIAL: QuotesState = { page: null, quotes: [], loading: false, error: null };

/**
 * The quotes feature's server state, in one place.
 *
 * providedIn: 'root' = ONE instance for the whole app. It outlives the components:
 * the router destroys QuoteList when you open a quote, but the loaded page stays
 * here, so Back shows it again without a new GET /api/quotes.
 *
 * Rules:
 * - All state is in ONE private signal, so an update is atomic.
 * - Components only READ (computed, no .set) and call methods.
 * - Updates are immutable: always a new state object, never push/splice.
 */
@Injectable({ providedIn: 'root' })
export class QuotesStore {
  private readonly quotesService = inject(QuotesService);
  private readonly auth = inject(AuthService);

  private readonly state = signal<QuotesState>(INITIAL);

  // Read-only views. computed() has no .set(), so a component can't write state.
  readonly page = computed(() => this.state().page);
  readonly quotes = computed(() => this.state().quotes);
  readonly loading = computed(() => this.state().loading);
  readonly error = computed(() => this.state().error);
  readonly isEmpty = computed(() => {
    const s = this.state();
    return !s.loading && !s.error && s.quotes.length === 0;
  });
  // The API returns a plain array with no total, so "fewer than a full page" is the only signal.
  readonly isLastPage = computed(() => this.state().quotes.length < PAGE_SIZE);

  // Quotes seen in a page or a create, by id, so the detail page can skip its GET.
  // Not a signal: nothing renders from it, it is only read inside getQuote().
  private readonly byId = new Map<number, Quote>();

  private request?: Subscription;

  // The token the cache was filled under. The store lives as long as the app,
  // but its data belongs to ONE login session.
  private cachedFor: string | null = null;

  /** GET /api/quotes?page=N&size=10. Already loaded (or loading) and no error → no request. */
  loadPage(page: number): void {
    this.dropCacheIfSessionChanged();
    const s = this.state();
    if (s.page === page && !s.error) {
      return;
    }
    this.fetch(page);
  }

  /** The quote from the store if we have it; otherwise GET /api/quotes/{id}. */
  getQuote(id: number): Observable<Quote> {
    this.dropCacheIfSessionChanged();
    const known = this.byId.get(id);
    if (known) {
      return of(known);
    }
    return this.quotesService.getQuote(id).pipe(tap(quote => this.byId.set(quote.id, quote)));
  }

  /**
   * POST /api/quotes. Remembers the new quote and reloads the loaded list page.
   * The new quote is NOT pushed into the current page: the server decides which
   * page it is on, and pushing would make a page of 11.
   */
  create(body: CreateQuoteRequest): Observable<Quote> {
    this.dropCacheIfSessionChanged();
    return this.quotesService.createQuote(body).pipe(
      tap(quote => {
        this.byId.set(quote.id, quote);
        const page = this.state().page;
        if (page !== null) {
          this.fetch(page);
        }
      }),
    );
  }

  // Delete method :-
  remove(id: number): Observable<void>{

    this.dropCacheIfSessionChanged();

    return this.quotesService.deleteQuote(id).pipe(
      tap(() => {
        this.byId.delete(id);

        const page = this.state().page;
        if(page !== null){
          this.fetch(page);
        }
      })
    )
  }
  

  /**
   * Log out, a 401 (session expired) or a new login all change the token. Data
   * cached under the old token must not be shown to the new session, so start
   * empty and cancel anything still in flight.
   * Checked at the start of every method: one place covers every logout path.
   */
  private dropCacheIfSessionChanged(): void {
    const token = this.auth.token();
    if (token === this.cachedFor) {
      return;
    }
    this.cachedFor = token;
    this.request?.unsubscribe();
    this.byId.clear();
    this.state.set(INITIAL);
  }

  private fetch(page: number): void {
    // Latest page wins: cancel the previous request (HttpClient aborts it), so a
    // late answer for page 2 can never overwrite page 3.
    this.request?.unsubscribe();
    this.state.update(s => ({ ...s, page, loading: true, error: null }));

    this.request = this.quotesService.getQuotes(page, PAGE_SIZE).subscribe({
      next: quotes => {
        quotes.forEach(q => this.byId.set(q.id, q));
        this.state.set({ page, quotes, loading: false, error: null });
      },
      // problemDetailsInterceptor already turned the failure into an ApiError
      // with a friendly message, e.g. "Size must be between 1 and 100."
      error: (err: ApiError) => {
        this.state.set({ page, quotes: [], loading: false, error: `Could not load quotes. ${err.message}` });
      },
    });
  }
}
