import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '../auth/auth.service';
import { problemDetailsInterceptor } from '../core/http/problem-details.interceptor';
import { Quote } from './quote';
import { PAGE_SIZE, QuotesStore } from './quotes.store';

const quote = (id: number): Quote => ({ id, author: `Author ${id}`, text: `Quote number ${id}.`, ownerId: 'u1' });
const fullPage = (first: number): Quote[] => Array.from({ length: PAGE_SIZE }, (_, i) => quote(first + i));

const isPage = (page: number) => (req: { url: string; params: { get(k: string): string | null } }) =>
  req.url === '/api/quotes' && req.params.get('page') === String(page) && req.params.get('size') === String(PAGE_SIZE);

describe('QuotesStore', () => {
  let store: QuotesStore;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      // Same error interceptor as the app, so the store receives an ApiError.
      providers: [provideHttpClient(withInterceptors([problemDetailsInterceptor])), provideHttpClientTesting()],
    });
    store = TestBed.inject(QuotesStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('loadPage: loading while in flight, then the quotes from GET /api/quotes?page=1&size=10', () => {
    store.loadPage(1);
    expect(store.loading()).toBe(true);
    expect(store.page()).toBe(1);

    http.expectOne(isPage(1)).flush(fullPage(1));

    expect(store.loading()).toBe(false);
    expect(store.quotes().length).toBe(10);
    expect(store.isLastPage()).toBe(false);
    expect(store.error()).toBeNull();
  });

  it('error: the real 400 ValidationProblemDetails becomes a friendly message', () => {
    store.loadPage(1);
    // The body my API really sends for a bad page (pinned by the Day 15 contract test).
    http.expectOne(isPage(1)).flush(
      {
        type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
        title: 'Invalid pagination parameters.',
        status: 400,
        errors: { page: ['Page must be at least 1.'], size: [] },
      },
      { status: 400, statusText: 'Bad Request' },
    );

    expect(store.loading()).toBe(false);
    expect(store.quotes()).toEqual([]);
    expect(store.error()).toBe('Could not load quotes. Page must be at least 1.');
    expect(store.isEmpty()).toBe(false); // an error is not "empty"
  });

  it('empty: [] past the last page → isEmpty and isLastPage', () => {
    store.loadPage(99);
    http.expectOne(isPage(99)).flush([]);

    expect(store.isEmpty()).toBe(true);
    expect(store.isLastPage()).toBe(true);
  });

  it('concurrent: loadPage(2) then loadPage(3) → page 2 is cancelled, page 3 wins', () => {
    store.loadPage(2);
    const req2 = http.expectOne(isPage(2));
    store.loadPage(3);
    const req3 = http.expectOne(isPage(3));

    expect(req2.cancelled).toBe(true);

    req3.flush(fullPage(21));
    expect(store.page()).toBe(3);
    expect(store.quotes()[0].id).toBe(21);

    // A late answer for page 2 has no subscriber left: it can't overwrite page 3.
    expect(() => req2.flush(fullPage(11))).toThrow();
    expect(store.quotes()[0].id).toBe(21);
  });

  it('the same page again (Back from a quote) sends no new request', () => {
    store.loadPage(1);
    http.expectOne(isPage(1)).flush(fullPage(1));

    store.loadPage(1);
    http.expectNone(isPage(1));
    expect(store.quotes().length).toBe(10);
  });

  it('the same page after an error is requested again', () => {
    store.loadPage(1);
    http.expectOne(isPage(1)).flush(null, { status: 500, statusText: 'Server Error' });

    store.loadPage(1);
    http.expectOne(isPage(1)).flush(fullPage(1));
    expect(store.error()).toBeNull();
  });

  it('getQuote: a quote from a loaded page comes from the store, with no GET /api/quotes/{id}', () => {
    store.loadPage(1);
    http.expectOne(isPage(1)).flush(fullPage(1));

    let result: Quote | undefined;
    store.getQuote(5).subscribe(q => (result = q));

    http.expectNone('/api/quotes/5');
    expect(result?.id).toBe(5);
  });

  it('getQuote: an unknown id is fetched once, then remembered', () => {
    let first: Quote | undefined;
    store.getQuote(42).subscribe(q => (first = q));
    http.expectOne('/api/quotes/42').flush(quote(42));
    expect(first?.id).toBe(42);

    store.getQuote(42).subscribe();
    http.expectNone('/api/quotes/42');
  });

  it('create: POSTs, remembers the new quote and reloads the loaded page', () => {
    store.loadPage(1);
    http.expectOne(isPage(1)).flush(fullPage(1));

    let created: Quote | undefined;
    store.create({ author: 'Seneca', text: 'Luck is what happens.' }).subscribe(q => (created = q));

    const post = http.expectOne(req => req.method === 'POST' && req.url === '/api/quotes');
    expect(post.request.body).toEqual({ author: 'Seneca', text: 'Luck is what happens.' });
    post.flush({ id: 77, author: 'Seneca', text: 'Luck is what happens.', ownerId: 'u1' });
    expect(created?.id).toBe(77);

    // The list is refreshed from the server, not patched by hand (no page of 11).
    expect(store.loading()).toBe(true);
    http.expectOne(isPage(1)).flush(fullPage(1));
    expect(store.quotes().length).toBe(10);

    // The detail page for the new quote needs no GET.
    store.getQuote(77).subscribe();
    http.expectNone('/api/quotes/77');
  });

  it('create with no page loaded does not load one', () => {
    store.create({ author: 'Seneca', text: 'Luck is what happens.' }).subscribe();
    http
      .expectOne(req => req.method === 'POST' && req.url === '/api/quotes')
      .flush({ id: 77, author: 'Seneca', text: 'Luck is what happens.', ownerId: 'u1' });

    http.expectNone(req => req.method === 'GET' && req.url === '/api/quotes');
  });

  it('a failed create changes nothing in the store', () => {
    store.loadPage(1);
    http.expectOne(isPage(1)).flush(fullPage(1));

    store.create({ author: 'a', text: 'Luck is what happens.' }).subscribe({ error: () => {} });
    http
      .expectOne(req => req.method === 'POST' && req.url === '/api/quotes')
      .flush(
        { title: 'Quote validation failed.', status: 400, errors: { Author: ['Author must be between 2 and 100 characters.'] } },
        { status: 400, statusText: 'Bad Request' },
      );

    http.expectNone(isPage(1));
    expect(store.quotes().length).toBe(10);
  });

    it('remove: DELETE /api/quotes/{id} (204) forgets the quote and reloads the page', () => {
    store.loadPage(1);
    http.expectOne(isPage(1)).flush(fullPage(1));

    let done = false;
    store.remove(5).subscribe(() => (done = true));

    const del = http.expectOne(r => r.method === 'DELETE' && r.url === '/api/quotes/5');
    del.flush(null, { status: 204, statusText: 'No Content' });
    expect(done).toBe(true);

    // The loaded page is fetched again; the server no longer returns quote 5.
    http.expectOne(isPage(1)).flush(fullPage(1).filter(q => q.id !== 5));
    expect(store.quotes().some(q => q.id === 5)).toBe(false);

    // Quote 5 is no longer cached → asking for it goes to the API (which now says 404).
    store.getQuote(5).subscribe({ error: () => {} });
    http
      .expectOne(r => r.method === 'GET' && r.url === '/api/quotes/5')
      .flush(null, { status: 404, statusText: 'Not Found' });
  });

  it('remove: a 403 (not the owner) changes nothing', () => {
    store.loadPage(1);
    http.expectOne(isPage(1)).flush(fullPage(1));

    let status = 0;
    store.remove(5).subscribe({ error: err => (status = err.status) });
    http
      .expectOne(r => r.method === 'DELETE' && r.url === '/api/quotes/5')
      .flush(null, { status: 403, statusText: 'Forbidden' });

    expect(status).toBe(403);
    http.expectNone(isPage(1));              // no reload
    expect(store.quotes().length).toBe(10);  // page unchanged

    store.getQuote(5).subscribe();
    http.expectNone('/api/quotes/5');        // still served from the cache
  });

  // Regression (the bug from verification): the store is providedIn root, so it
  // outlived the login session. After Log out → Log in, the list and detail came
  // from the previous session's cache with no request.
  it('logout → login drops the cache: the list and the detail are fetched again', () => {
    const auth = TestBed.inject(AuthService);
    const logIn = (token: string) => {
      auth.login('test@example.com', 'pw').subscribe();
      http.expectOne('/api/auth/login').flush({ access_token: token, refresh_token: 'r', expires_in: 900 });
    };

    logIn('token-A');
    store.loadPage(1);
    http.expectOne(isPage(1)).flush(fullPage(1));

    auth.logout();
    logIn('token-B');

    store.loadPage(1);
    expect(store.loading()).toBe(true); // not the old session's quotes
    http.expectOne(isPage(1)).flush(fullPage(1));

    auth.logout();
    logIn('token-C');
    store.getQuote(5).subscribe();
    http.expectOne('/api/quotes/5').flush(quote(5));
  });

  it('state is read-only from outside: the public signals have no set/update', () => {
    expect('set' in store.quotes).toBe(false);
    expect('update' in store.loading).toBe(false);
    expect('set' in store.error).toBe(false);
  });
});
