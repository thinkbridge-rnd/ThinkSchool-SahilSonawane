import { Component, inject, signal } from '@angular/core';
import { AuthService } from './auth/auth.service';
import { LoginForm } from './auth/login-form/login-form';
import { Quote } from './quotes/quote';
import { QuoteDetail } from './quotes/quote-detail/quote-detail';
import { QuoteForm } from './quotes/quote-form/quote-form';
import { QuoteFormSignal } from './quotes/quote-form-signal/quote-form-signal';
import { QuoteList } from './quotes/quote-list/quote-list';

// Both create-quote forms side by side: Reactive Forms and Signal Forms, same
// API, same outputs. Their element IDs differ ("quote-" vs "signal-quote-").
@Component({
  selector: 'app-root',
  imports: [QuoteList, QuoteDetail, QuoteForm, QuoteFormSignal, LoginForm],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  protected readonly auth = inject(AuthService);

  readonly selectedId = signal<number | null>(null);
  readonly sessionNotice = signal<string | null>(null);

  onCreated(quote: Quote): void {
    // Show the new quote in the detail panel.
    this.selectedId.set(quote.id);
  }

  onSessionExpired(): void {
    this.sessionNotice.set('Your session expired. Please log in again.');
  }

  logout(): void {
    this.auth.logout();
    this.sessionNotice.set(null);
    this.selectedId.set(null);
  }
}
