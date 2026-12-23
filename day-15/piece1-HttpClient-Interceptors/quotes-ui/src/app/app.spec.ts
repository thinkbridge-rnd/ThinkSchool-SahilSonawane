import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { App } from './app';
import { AuthService } from './auth/auth.service';

describe('App', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('should render the "Quotes" heading', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Quotes');
  });

  it('logged out: shows the login form and loads no quotes', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('app-login-form')).not.toBeNull();
    expect(compiled.querySelector('app-quote-form-signal')).toBeNull();
    http.expectNone(req => req.url === '/api/quotes');
  });

  it('logged in: shows the quote form and the list', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    TestBed.inject(AuthService).login('test@example.com', 'pw').subscribe();
    http
      .expectOne('/api/auth/login')
      .flush({ access_token: 'abc', refresh_token: 'r', expires_in: 900 });
    await fixture.whenStable();

    http.expectOne(req => req.url === '/api/quotes').flush([]);
    await fixture.whenStable();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-quote-form')).not.toBeNull();
    expect(compiled.querySelector('app-quote-form-signal')).not.toBeNull();
    // Both forms on one page: no element ID may appear twice.
    const ids = Array.from(compiled.querySelectorAll('[id]')).map(el => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(compiled.querySelector('app-login-form')).toBeNull();
    expect(compiled.querySelector('.logout')).not.toBeNull();
  });
});
