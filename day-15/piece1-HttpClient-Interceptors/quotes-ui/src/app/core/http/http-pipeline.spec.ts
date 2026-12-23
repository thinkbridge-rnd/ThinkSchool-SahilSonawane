import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { authInterceptor } from '../../auth/auth.interceptor';
import { AuthService } from '../../auth/auth.service';
import { ApiError, NETWORK_MESSAGE } from '../api-error';
import { problemDetailsInterceptor } from './problem-details.interceptor';
import { retryInterceptor } from './retry.interceptor';

// The whole chain, in the SAME order as app.config.ts.
describe('HTTP pipeline: auth → problemDetails → retry', () => {
  let http: HttpTestingController;
  let client: HttpClient;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor, problemDetailsInterceptor, retryInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  const URL = '/api/quotes?page=1&size=10';
  const fail = (status: number) => ({ status, statusText: 'x' });

  it('GET 503 → 503 → 200: succeeds after waiting 300 ms, then 600 ms', () => {
    let result: unknown;
    client.get(URL).subscribe(r => (result = r));

    http.expectOne(URL).flush(null, fail(503));

    vi.advanceTimersByTime(299);
    http.expectNone(URL); // not yet: backoff 1 is 300 ms
    vi.advanceTimersByTime(1);
    http.expectOne(URL).flush(null, fail(503));

    vi.advanceTimersByTime(599);
    http.expectNone(URL); // backoff 2 is 600 ms
    vi.advanceTimersByTime(1);
    http.expectOne(URL).flush([{ id: 1, author: 'a', text: 'b', ownerId: 'u' }]);

    expect(result).toEqual([{ id: 1, author: 'a', text: 'b', ownerId: 'u' }]);
  });

  it('GET status 0 three times → gives up after 2 retries with the network ApiError', () => {
    let error: unknown;
    client.get(URL).subscribe({ error: e => (error = e) });

    http.expectOne(URL).error(new ProgressEvent('error'));
    vi.advanceTimersByTime(300);
    http.expectOne(URL).error(new ProgressEvent('error'));
    vi.advanceTimersByTime(600);
    http.expectOne(URL).error(new ProgressEvent('error'));
    vi.advanceTimersByTime(10_000);
    http.expectNone(URL); // no 4th attempt

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).message).toBe(NETWORK_MESSAGE);
  });

  it('GET 400 (real page=0 body) is NOT retried and surfaces the friendly message', () => {
    let error: unknown;
    client.get('/api/quotes?page=0&size=10').subscribe({ error: e => (error = e) });

    http.expectOne('/api/quotes?page=0&size=10').flush(
      {
        title: 'Invalid pagination parameters.',
        status: 400,
        errors: { page: ['Page must be at least 1.'], size: [] },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    vi.advanceTimersByTime(10_000);
    http.expectNone('/api/quotes?page=0&size=10');

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe('Page must be at least 1.');
  });

  it('GET 404 is NOT retried', () => {
    let error: unknown;
    client.get('/api/quotes/999999').subscribe({ error: e => (error = e) });

    http.expectOne('/api/quotes/999999').flush(null, fail(404));
    vi.advanceTimersByTime(10_000);
    http.expectNone('/api/quotes/999999');

    expect((error as ApiError).status).toBe(404);
  });

  it('POST 503 is NOT retried (not idempotent: could create a duplicate quote)', () => {
    let error: unknown;
    client.post('/api/quotes', { author: 'Seneca', text: 'Hello world' }).subscribe({ error: e => (error = e) });

    http.expectOne('/api/quotes').flush(null, fail(503));
    vi.advanceTimersByTime(10_000);
    http.expectNone('/api/quotes');

    expect((error as ApiError).status).toBe(503);
  });

  it('every attempt, including retries, carries the Bearer header', () => {
    TestBed.inject(AuthService).login('test@example.com', 'pw').subscribe();
    http.expectOne('/api/auth/login').flush({ access_token: 'abc', refresh_token: 'r', expires_in: 900 });

    client.get(URL).subscribe();

    const first = http.expectOne(URL);
    expect(first.request.headers.get('Authorization')).toBe('Bearer abc');
    first.flush(null, fail(503));

    vi.advanceTimersByTime(300);
    const retry = http.expectOne(URL);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer abc');
    retry.flush([]);
  });
});
