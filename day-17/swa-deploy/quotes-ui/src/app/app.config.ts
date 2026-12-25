import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding, withViewTransitions } from '@angular/router';
import { routes } from './app.routes';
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
    // withComponentInputBinding: route params and query params arrive as
    // component inputs (:id → QuoteDetailPage.id, ?returnUrl → LoginPage.returnUrl).
    // withViewTransitions: each navigation runs inside document.startViewTransition()
    // where the browser supports it; elsewhere it just navigates.
    // skipInitialTransition (Day 17, Lighthouse): no transition for the FIRST
    // navigation at page load (including the guard's redirect to /login). There
    // is nothing to animate yet, and snapshotting the page while the app boots
    // cost ~1 s of main-thread time on a throttled phone (TBT 1,100 ms).
    provideRouter(
      routes,
      withComponentInputBinding(),
      withViewTransitions({ skipInitialTransition: true }),
    ),
    provideHttpClient(withInterceptors([authInterceptor, problemDetailsInterceptor, retryInterceptor])),
  ]
};
