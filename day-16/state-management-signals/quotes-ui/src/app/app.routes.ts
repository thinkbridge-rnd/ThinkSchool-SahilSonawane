import { Routes } from '@angular/router';
import { authGuard } from './auth/auth.guard';

// Every page is lazy: loadComponent + a dynamic import() makes the build put the
// page in its own chunk, downloaded the first time the route is visited.
// Never import a page class statically anywhere else, or it is pulled back into
// the main bundle and the chunk disappears.
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'quotes' },
  {
    path: 'login',
    title: 'Log in · Quotes',
    loadComponent: () => import('./auth/login-page/login-page').then(m => m.LoginPage),
  },
  {
    path: 'quotes',
    title: 'Quotes',
    canActivate: [authGuard],
    loadComponent: () => import('./quotes/quote-list-page/quote-list-page').then(m => m.QuoteListPage),
  },
  {
    // :id is the quote's `id` field from GET /api/quotes (a C# int in the API).
    path: 'quotes/:id',
    title: 'Quote · Quotes',
    canActivate: [authGuard],
    loadComponent: () => import('./quotes/quote-detail-page/quote-detail-page').then(m => m.QuoteDetailPage),
  },
  {
    path: '**',
    title: 'Page not found · Quotes',
    loadComponent: () => import('./not-found/not-found').then(m => m.NotFound),
  },
];
