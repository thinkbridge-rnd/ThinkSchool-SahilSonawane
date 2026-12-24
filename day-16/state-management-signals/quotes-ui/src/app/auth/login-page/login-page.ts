import { Component, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { LoginForm } from '../login-form/login-form';

/** Only an in-app path; anything else (missing, '//host', 'https://…') goes to /quotes. */
export function safeReturnUrl(url: string | undefined): string {
  return url && url.startsWith('/') && !url.startsWith('//') ? url : '/quotes';
}

@Component({
  selector: 'app-login-page',
  imports: [LoginForm],
  templateUrl: './login-page.html',
  styleUrl: './login-page.css',
})
export class LoginPage {
  private readonly router = inject(Router);

  // Bound from the query string by withComponentInputBinding():
  // /login?returnUrl=%2Fquotes%2F5&expired=1
  readonly returnUrl = input<string>();
  readonly expired = input<string>();

  onLoggedIn(): void {
    this.router.navigateByUrl(safeReturnUrl(this.returnUrl()));
  }
}
