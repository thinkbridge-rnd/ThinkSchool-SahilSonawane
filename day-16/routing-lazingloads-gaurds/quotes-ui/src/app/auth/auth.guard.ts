import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

// Hides the quote screens from logged-out users. This is UX, not security:
// GET /api/quotes and GET /api/quotes/{id} are anonymous in the API, and the API
// itself protects POST /api/quotes (can-edit-quotes).
//
// Returns a UrlTree instead of calling router.navigate(): the router then
// cancels this navigation and redirects in one step.
export const authGuard: CanActivateFn = (_route, state) => {
  if (inject(AuthService).isLoggedIn()) {
    return true;
  }
  return inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};
