import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { authInterceptor } from './auth/auth.interceptor';
import { problemDetailsInterceptor } from './core/http/problem-details.interceptor';
import { retryInterceptor } from './core/http/retry.interceptor';

// Order matters. Requests pass through left → right; responses and errors
// come back right → left:
//   auth → problemDetails → retry → network
// - auth first: every attempt, including retries, carries the Bearer header.
// - retry innermost: it must see the RAW HttpErrorResponse to read .status
//   (408/429/5xx/0). If it sat outside problemDetails, it would get an ApiError.
// - problemDetails outside retry: it maps only the FINAL error, once, after
//   the retries are used up.
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([authInterceptor, problemDetailsInterceptor, retryInterceptor])),
  ]
};
