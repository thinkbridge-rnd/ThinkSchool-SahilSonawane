import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { problemDetailsInterceptor } from '../../core/http/problem-details.interceptor';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '../auth.service';
import { LoginForm } from './login-form';

describe('LoginForm', () => {
  let fixture: ComponentFixture<LoginForm>;
  let http: HttpTestingController;
  let root: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [LoginForm],
      // Same error interceptor as the app, so the component receives an ApiError here too.
      providers: [provideHttpClient(withInterceptors([problemDetailsInterceptor])), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(LoginForm);
    http = TestBed.inject(HttpTestingController);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  afterEach(() => {
    http.verify();
  });

  const email = () => root.querySelector<HTMLInputElement>('#login-email')!;
  const password = () => root.querySelector<HTMLInputElement>('#login-password')!;

  async function fill(field: HTMLInputElement, value: string): Promise<void> {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function submit(): Promise<void> {
    root.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  it('empty submit sends nothing and focuses Email', async () => {
    await submit();

    http.expectNone('/api/auth/login');
    expect(root.querySelector('#login-email-error')?.textContent).toContain('Email is required.');
    expect(email().getAttribute('aria-describedby')).toBe('login-email-error');
    expect(document.activeElement).toBe(email());
  });

  it('200 stores the token and emits loggedIn', async () => {
    let loggedIn = false;
    fixture.componentInstance.loggedIn.subscribe(() => (loggedIn = true));

    await fill(email(), 'test@example.com');
    await fill(password(), 'secret');
    await submit();

    const req = http.expectOne('/api/auth/login');
    expect(req.request.body).toEqual({ email: 'test@example.com', password: 'secret' });
    req.flush({ access_token: 'abc', refresh_token: 'r', expires_in: 900 });
    await fixture.whenStable();

    expect(TestBed.inject(AuthService).token()).toBe('abc');
    expect(loggedIn).toBe(true);
  });

  it('401 shows "Email or password is wrong." and clears the password', async () => {
    await fill(email(), 'test@example.com');
    await fill(password(), 'wrong');
    await submit();

    http.expectOne('/api/auth/login').flush(null, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Email or password is wrong.');
    expect(TestBed.inject(AuthService).token()).toBeNull();
    expect(password().value).toBe('');
  });
});
