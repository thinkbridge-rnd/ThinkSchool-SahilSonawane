import { Component, inject, signal } from '@angular/core';
import { AuthService } from './auth/auth.service';
import { LoginForm } from './auth/login-form/login-form';
import { Quote } from './quotes/quote';
import { QuoteDetail } from './quotes/quote-detail/quote-detail';
import { QuoteFormSignal } from './quotes/quote-form-signal/quote-form-signal';
import { QuoteList } from './quotes/quote-list/quote-list';

// Piece 2 renders the Signal Forms version. The Reactive Forms version
// (quotes/quote-form) stays in the project for the side-by-side comparison.
@Component({
  selector: 'app-root',
  imports: [QuoteList, QuoteDetail, QuoteFormSignal, LoginForm],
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
