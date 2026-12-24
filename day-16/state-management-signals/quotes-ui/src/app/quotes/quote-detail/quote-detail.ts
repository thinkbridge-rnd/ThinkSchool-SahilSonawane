import { Component, inject, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ApiError } from '../../core/api-error';
import { Observable, Subject, catchError, map, merge, of, startWith, switchMap } from 'rxjs';
import { Quote } from '../quote';
import { QuotesStore } from '../quotes.store';

export type DetailState =
  | { status: 'idle' }
  | { status: 'loading'; id: number }
  | { status: 'loaded'; quote: Quote }
  | { status: 'not-found'; id: number }
  | { status: 'error'; id: number; message: string };

const IDLE: DetailState = { status: 'idle' };

@Component({
  selector: 'app-quote-detail',
  templateUrl: './quote-detail.html',
  styleUrl: './quote-detail.css',
})
export class QuoteDetail {
  private readonly store = inject(QuotesStore);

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
    // From the store if a loaded page already had it (no request), else GET /api/quotes/{id}.
    return this.store.getQuote(id).pipe(
      map((quote): DetailState => ({ status: 'loaded', quote })),
      catchError((err: ApiError) => of(this.toFailure(id, err))),
      startWith(loading),
    );
  }

  private toFailure(id: number, err: ApiError): DetailState {
    return err.status === 404
      ? { status: 'not-found', id }
      : { status: 'error', id, message: err.message };
  }
}
