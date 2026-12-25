import { Component, inject, input,output,signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ApiError } from '../../core/api-error';
import { Observable, Subject, catchError, map, merge, of, startWith, switchMap } from 'rxjs';
import { Quote } from '../quote';
import { QuotesStore } from '../quotes.store';
import { AuthService } from '../../auth/auth.service';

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
  private readonly auth = inject(AuthService);

  readonly quoteId = input<number | null>(null);

  readonly deleted = output<number>();
  readonly sessionExpired = output<void>();

  readonly deleting = signal(false);
  readonly deleteError = signal<string | null>(null);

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
  
    delete(quote: Quote): void {
    
    if (this.deleting()) {
      return;
    }
    if (!confirm(`Delete quote #${quote.id} by ${quote.author}? This can't be undone.`)) {
      return;
    }

    this.deleting.set(true);
    this.deleteError.set(null);

    this.store.remove(quote.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.deleted.emit(quote.id);
      },
      error: (err: ApiError) => {
        this.deleting.set(false);
        this.handleDeleteError(err);
      },
    });
  }

  private handleDeleteError(err: ApiError): void {
    if (err.status === 401) {
      this.auth.logout();
      this.sessionExpired.emit();
      return;
    }
    this.deleteError.set(
      err.status === 403
        ? 'You can only delete your own quotes.'
        : err.status === 404
          ? 'This quote was already deleted.'
          : 'Could not delete the quote. Try again.',
    );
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
