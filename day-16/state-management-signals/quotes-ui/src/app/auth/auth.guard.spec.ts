import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { AuthService } from './auth.service';
import { authGuard } from './auth.guard';

describe('authGuard', () => {
  function runGuard(loggedIn: boolean, url: string) {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: { isLoggedIn: signal(loggedIn) } }],
    });
    return TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    );
  }

  it('logged in → true (the route opens)', () => {
    expect(runGuard(true, '/quotes/5')).toBe(true);
  });

  it('logged out → UrlTree to /login with returnUrl = the attempted URL', () => {
    const result = runGuard(false, '/quotes/5');

    expect(result).toBeInstanceOf(UrlTree);
    const tree = result as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(tree).split('?')[0]).toBe('/login');
    expect(tree.queryParams['returnUrl']).toBe('/quotes/5');
  });
});
