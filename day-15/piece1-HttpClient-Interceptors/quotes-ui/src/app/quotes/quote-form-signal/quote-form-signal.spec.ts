import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { problemDetailsInterceptor } from '../../core/http/problem-details.interceptor';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '../../auth/auth.service';
import { Quote } from '../quote';
import { QuoteFormSignal } from './quote-form-signal';

const VALID_TEXT = 'Luck is what happens when preparation meets opportunity.';

describe('QuoteFormSignal (Signal Forms)', () => {
  let fixture: ComponentFixture<QuoteFormSignal>;
  let http: HttpTestingController;
  let root: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [QuoteFormSignal],
      // Same error interceptor as the app, so the component receives an ApiError here too.
      providers: [provideHttpClient(withInterceptors([problemDetailsInterceptor])), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(QuoteFormSignal);
    http = TestBed.inject(HttpTestingController);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  afterEach(() => {
    http.verify();
  });

  const author = () => root.querySelector<HTMLInputElement>('#signal-quote-author')!;
  const text = () => root.querySelector<HTMLTextAreaElement>('#signal-quote-text')!;
  const button = () => root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const form = () => fixture.componentInstance.f;

  // submit() and the save action are async (Promises): let them run, then render.
  async function settle(): Promise<void> {
    await new Promise(resolve => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function fill(field: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function blur(field: HTMLElement): Promise<void> {
    field.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
  }

  async function submit(): Promise<void> {
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  }

  async function fillValidAndSubmit(): Promise<void> {
    await fill(author(), 'Seneca');
    await fill(text(), VALID_TEXT);
    await submit();
  }

  it('pristine: not dirty, not touched, invalid but no error shown', () => {
    expect(form().author().dirty()).toBe(false);
    expect(form().author().touched()).toBe(false);
    expect(form().author().invalid()).toBe(true);
    expect(root.querySelector('.error')).toBeNull();
    expect(author().getAttribute('aria-invalid')).toBeNull();
  });

  it('dirty after typing, touched after blur; the error shows only once touched', async () => {
    await fill(author(), 'a');
    expect(form().author().dirty()).toBe(true);
    expect(form().author().touched()).toBe(false);
    expect(root.querySelector('#signal-quote-author-error')).toBeNull();

    await blur(author());
    expect(form().author().touched()).toBe(true);
    expect(root.querySelector('#signal-quote-author-error')?.textContent).toContain('between 2 and 100');
  });

  it('typing updates the model signal', async () => {
    await fill(author(), 'Seneca');
    expect(fixture.componentInstance.model().author).toBe('Seneca');
  });

  it('empty submit: sends nothing, shows both errors, focuses Author, links the error', async () => {
    await submit();

    http.expectNone('/api/quotes');
    expect(root.querySelector('#signal-quote-author-error')?.textContent).toContain('Author is required.');
    expect(root.querySelector('#signal-quote-text-error')?.textContent).toContain('Text is required.');
    expect(author().getAttribute('aria-invalid')).toBe('true');
    expect(author().getAttribute('aria-describedby')).toBe('signal-quote-author-hint signal-quote-author-error');
    expect(document.activeElement).toBe(author());
  });

  it('whitespace-only author is invalid (the API trims)', async () => {
    await fill(author(), '     ');
    await fill(text(), VALID_TEXT);
    await submit();

    http.expectNone('/api/quotes');
    expect(root.querySelector('#signal-quote-author-error')?.textContent).toContain('Author is required.');
  });

  it('author of 101 and text of 1001 characters are invalid', async () => {
    await fill(author(), 'a'.repeat(101));
    await fill(text(), 'b'.repeat(1001));
    await submit();

    http.expectNone('/api/quotes');
    expect(root.querySelector('#signal-quote-author-error')?.textContent).toContain('between 2 and 100');
    expect(root.querySelector('#signal-quote-text-error')?.textContent).toContain('between 5 and 1000');
  });

  it('accepts the exact limits: author 100, text 1000', async () => {
    await fill(author(), 'a'.repeat(100));
    await fill(text(), 'b'.repeat(1000));
    await submit();

    http.expectOne('/api/quotes').flush({ id: 1, author: 'a', text: 'b', ownerId: 'u1' });
    await settle();
  });

  it('clean submit: POSTs only trimmed { author, text }, shows Saving…, then success + reset', async () => {
    let created: Quote | undefined;
    fixture.componentInstance.created.subscribe(quote => (created = quote));

    await fill(author(), '  Seneca  ');
    await fill(text(), `  ${VALID_TEXT}  `);
    await submit();

    const req = http.expectOne('/api/quotes');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ author: 'Seneca', text: VALID_TEXT });
    expect(button().getAttribute('aria-disabled')).toBe('true');
    expect(button().textContent).toContain('Saving…');

    req.flush({ id: 7, author: 'Seneca', text: VALID_TEXT, ownerId: 'u1' });
    await settle();

    expect(root.querySelector('.status')?.textContent).toContain('Quote #7 saved.');
    expect(author().value).toBe('');
    expect(text().value).toBe('');
    expect(form().author().touched()).toBe(false);
    expect(form().author().dirty()).toBe(false);
    expect(root.querySelector('.error')).toBeNull();
    expect(button().getAttribute('aria-disabled')).toBeNull();
    expect(created?.id).toBe(7);
  });

  it('a second submit while saving sends no second request', async () => {
    await fillValidAndSubmit();
    await submit();

    const reqs = http.match('/api/quotes');
    expect(reqs.length).toBe(1);
    reqs[0].flush({ id: 1, author: 'Seneca', text: VALID_TEXT, ownerId: 'u1' });
    await settle();
  });

  it('failed submit, 400 errors.Author: server message on the Author field + focus', async () => {
    await fillValidAndSubmit();

    http.expectOne('/api/quotes').flush(
      { title: 'Quote validation failed.', errors: { Author: ['Author must be between 2 and 100 characters.'] } },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();

    expect(root.querySelector('#signal-quote-author-error')?.textContent).toContain(
      'Author must be between 2 and 100 characters.',
    );
    expect(author().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(author());
    expect(button().getAttribute('aria-disabled')).toBeNull();
  });

  it('after a 400 on Author, editing Author clears the server error', async () => {
    await fillValidAndSubmit();
    http.expectOne('/api/quotes').flush(
      { title: 'Quote validation failed.', errors: { Author: ['Server says no.'] } },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();
    expect(root.querySelector('#signal-quote-author-error')?.textContent).toContain('Server says no.');

    await fill(author(), 'Seneca the Younger');

    expect(root.querySelector('#signal-quote-author-error')).toBeNull();
    expect(form().author().invalid()).toBe(false);
  });

  it('failed submit, unknown 400 key: form-level error', async () => {
    await fillValidAndSubmit();

    http.expectOne('/api/quotes').flush(
      { title: 'Quote validation failed.', errors: { Quote: ['Owner is required.'] } },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Owner is required.');
  });

  it('failed submit, 500: keeps the typed values, form-level error', async () => {
    await fillValidAndSubmit();

    http.expectOne('/api/quotes').flush(null, { status: 500, statusText: 'Server Error' });
    await settle();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Could not save the quote. Try again.');
    expect(author().value).toBe('Seneca');
    expect(text().value).toBe(VALID_TEXT);
  });

  it('failed submit, 401: logs out and emits sessionExpired', async () => {
    const auth = TestBed.inject(AuthService);
    auth.login('test@example.com', 'pw').subscribe();
    http
      .expectOne('/api/auth/login')
      .flush({ access_token: 'abc', refresh_token: 'r', expires_in: 900 });

    let expired = false;
    fixture.componentInstance.sessionExpired.subscribe(() => (expired = true));

    await fillValidAndSubmit();
    http.expectOne('/api/quotes').flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();

    expect(auth.token()).toBeNull();
    expect(expired).toBe(true);
  });
});
