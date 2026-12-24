import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { App } from './app';
import { routes } from './app.routes';
import { AuthService } from './auth/auth.service';
import { problemDetailsInterceptor } from './core/http/problem-details.interceptor';
import { Quote } from './quotes/quote';

const quote5: Quote = { id: 5, author: 'Seneca', text: 'Luck is what happens when preparation meets opportunity.', ownerId: 'u1' };

// The REAL routes (lazy pages, guard, input binding), driven through the router.
describe('App routing', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(withInterceptors([problemDetailsInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  function logIn(): void {
    TestBed.inject(AuthService).login('test@example.com', 'pw').subscribe();
    http.expectOne('/api/auth/login').flush({ access_token: 'abc', refresh_token: 'r', expires_in: 900 });
  }

  function currentUrl() {
    const router = TestBed.inject(Router);
    return router.parseUrl(router.url);
  }

  function path(): string {
    return '/' + (currentUrl().root.children['primary']?.segments.map(s => s.path).join('/') ?? '');
  }

  it('the shell renders the "Quotes" heading', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('h1')?.textContent).toContain('Quotes');
  });

  it('guard: logged out, /quotes redirects to /login?returnUrl=/quotes and loads no quotes', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/quotes');

    expect(path()).toBe('/login');
    expect(currentUrl().queryParams['returnUrl']).toBe('/quotes');
    expect(harness.routeNativeElement?.querySelector('app-login-form')).not.toBeNull();
    http.expectNone(req => req.url === '/api/quotes');
  });

  it('guard: logged out, /quotes/5 keeps the detail URL in returnUrl and sends no request', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/quotes/5');

    expect(path()).toBe('/login');
    expect(currentUrl().queryParams['returnUrl']).toBe('/quotes/5');
    http.expectNone('/api/quotes/5');
  });

  it('guard: logged in, /quotes renders the Reactive form and the list', async () => {
    logIn();
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/quotes');
    http.expectOne(req => req.url === '/api/quotes').flush([quote5]);
    await harness.fixture.whenStable();

    const page = harness.routeNativeElement!;
    expect(path()).toBe('/quotes');
    expect(page.querySelector('app-quote-form')).not.toBeNull();
    // The card is a link to the detail route, built from the API's id field.
    expect(page.querySelector('a.card')?.getAttribute('href')).toBe('/quotes/5');
    // No element ID may appear twice on the page.
    const ids = Array.from(page.querySelectorAll('[id]')).map(el => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // Regression: the page used to be a signal inside QuoteList, so opening a quote
  // and pressing Back recreated the list on page 1.
  it('the list page lives in the URL: /quotes?page=2 loads GET /api/quotes?page=2', async () => {
    logIn();
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/quotes?page=2');

    http.expectOne(req => req.url === '/api/quotes' && req.params.get('page') === '2').flush([quote5]);
    await harness.fixture.whenStable();
    expect(harness.routeNativeElement?.textContent).toContain('Page 2');
  });

  it('Next → writes ?page=2 to the URL and loads page 2', async () => {
    logIn();
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/quotes');
    const fullPage = Array.from({ length: 10 }, (_, i) => ({ ...quote5, id: i + 1 }));
    http.expectOne(req => req.url === '/api/quotes' && req.params.get('page') === '1').flush(fullPage);
    await harness.fixture.whenStable();

    const next = Array.from(harness.routeNativeElement!.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Next'),
    )!;
    next.click();
    await harness.fixture.whenStable();

    expect(currentUrl().queryParams['page']).toBe('2');
    http.expectOne(req => req.url === '/api/quotes' && req.params.get('page') === '2').flush([]);
  });

  it('logged in, /quotes/5 calls GET /api/quotes/5 and shows the quote', async () => {
    logIn();
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/quotes/5');
    http.expectOne('/api/quotes/5').flush(quote5);
    await harness.fixture.whenStable();

    expect(harness.routeNativeElement?.textContent).toContain('Seneca');
  });

  it.each(['abc', '0', '1.5'])('logged in, /quotes/%s shows "Invalid quote id" and sends no request', async raw => {
    logIn();
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/quotes/${raw}`);

    expect(harness.routeNativeElement?.textContent).toContain('Invalid quote id');
    http.expectNone(req => req.url.startsWith('/api/quotes/'));
  });

  it('an unknown URL shows "Page not found"', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/nope');

    expect(harness.routeNativeElement?.textContent).toContain('Page not found');
  });

  it('logging in from /login?returnUrl=/quotes/5 lands on /quotes/5', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/login?returnUrl=%2Fquotes%2F5');
    const page = harness.routeNativeElement!;

    const fill = (selector: string, value: string) => {
      const input = page.querySelector<HTMLInputElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    fill('#login-email', 'test@example.com');
    fill('#login-password', 'pw');
    page.querySelector('form')!.dispatchEvent(new Event('submit'));
    await harness.fixture.whenStable();

    http.expectOne('/api/auth/login').flush({ access_token: 'abc', refresh_token: 'r', expires_in: 900 });
    await harness.fixture.whenStable();

    expect(path()).toBe('/quotes/5');
    http.expectOne('/api/quotes/5').flush(quote5);
  });
});
