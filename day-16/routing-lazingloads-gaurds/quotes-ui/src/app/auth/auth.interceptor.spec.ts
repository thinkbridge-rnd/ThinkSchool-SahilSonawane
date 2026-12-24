import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('authInterceptor', () => {
  let http: HttpTestingController;
  let client: HttpClient;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
  });

  afterEach(() => {
    http.verify();
  });

  it('adds no Authorization header when logged out', () => {
    client.get('/api/quotes').subscribe();

    const req = http.expectOne('/api/quotes');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush([]);
  });

  it('adds "Bearer <token>" when logged in', () => {
    TestBed.inject(AuthService).login('test@example.com', 'pw').subscribe();
    http
      .expectOne('/api/auth/login')
      .flush({ access_token: 'abc', refresh_token: 'r', expires_in: 900 });

    client.post('/api/quotes', { author: 'Seneca', text: 'Hello world' }).subscribe();

    const req = http.expectOne('/api/quotes');
    expect(req.request.headers.get('Authorization')).toBe('Bearer abc');
    req.flush({});
  });
});
