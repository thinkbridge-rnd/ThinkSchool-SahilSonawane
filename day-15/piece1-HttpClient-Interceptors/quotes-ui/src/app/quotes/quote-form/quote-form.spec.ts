import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { problemDetailsInterceptor } from '../../core/http/problem-details.interceptor';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '../../auth/auth.service';
import { Quote } from '../quote';
import { QuoteForm } from './quote-form';

const VALID_TEXT = 'Luck is what happens when preparation meets opportunity.';

describe('QuoteForm', () => {
  let fixture: ComponentFixture<QuoteForm>;
  let http: HttpTestingController;
  let root: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [QuoteForm],
      // Same error interceptor as the app, so the component receives an ApiError here too.
      providers: [provideHttpClient(withInterceptors([problemDetailsInterceptor])), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(QuoteForm);
    http = TestBed.inject(HttpTestingController);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  afterEach(() => {
    http.verify();
  });

  const author = () => root.querySelector<HTMLInputElement>('#quote-author')!;
  const text = () => root.querySelector<HTMLTextAreaElement>('#quote-text')!;
  const button = () => root.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  async function fill(field: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function submit(): Promise<void> {
    root.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  async function fillValidAndSubmit(): Promise<void> {
    await fill(author(), 'Seneca');
    await fill(text(), VALID_TEXT);
    await submit();
  }

  it('empty submit: sends nothing, shows both errors, focuses Author, links the error', async () => {
    await submit();

    http.expectNone('/api/quotes');
    expect(root.querySelector('#quote-author-error')?.textContent).toContain('Author is required.');
    expect(root.querySelector('#quote-text-error')?.textContent).toContain('Text is required.');
    expect(author().getAttribute('aria-invalid')).toBe('true');
    expect(author().getAttribute('aria-describedby')).toBe('quote-author-hint quote-author-error');
    expect(document.activeElement).toBe(author());
  });

  it('does not show errors before the user touches the form', () => {
    expect(root.querySelector('.error')).toBeNull();
    expect(author().getAttribute('aria-invalid')).toBeNull();
    expect(author().getAttribute('aria-describedby')).toBe('quote-author-hint');
  });

  it('whitespace-only author is invalid (the API trims)', async () => {
    await fill(author(), '     ');
    await fill(text(), VALID_TEXT);
    await submit();

    http.expectNone('/api/quotes');
    expect(root.querySelector('#quote-author-error')?.textContent).toContain('Author is required.');
  });

  it('author of 101 and text of 1001 characters are invalid', async () => {
    await fill(author(), 'a'.repeat(101));
    await fill(text(), 'b'.repeat(1001));
    await submit();

    http.expectNone('/api/quotes');
    expect(root.querySelector('#quote-author-error')?.textContent).toContain('between 2 and 100');
    expect(root.querySelector('#quote-text-error')?.textContent).toContain('between 5 and 1000');
  });

  it('accepts the exact limits: author 100, text 1000', async () => {
    await fill(author(), 'a'.repeat(100));
    await fill(text(), 'b'.repeat(1000));
    await submit();

    http.expectOne('/api/quotes').flush({ id: 1, author: 'a', text: 'b', ownerId: 'u1' });
  });

  it('valid submit: POSTs only trimmed { author, text }, shows Saving…, then success + reset', async () => {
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
    await fixture.whenStable();

    expect(root.querySelector('.status')?.textContent).toContain('Quote #7 saved.');
    expect(author().value).toBe('');
    expect(text().value).toBe('');
    expect(root.querySelector('.error')).toBeNull();
    expect(button().getAttribute('aria-disabled')).toBeNull();
    expect(created?.id).toBe(7);
  });

  // Bug caught in manual verification: with [disabled], Chrome dropped focus
  // from the button while saving, so the next Tab restarted at the top of the page.
  it('keeps keyboard focus on the Save button while saving and after success', async () => {
    await fill(author(), 'Seneca');
    await fill(text(), VALID_TEXT);
    button().focus();
    await submit();

    expect(button().disabled).toBe(false);
    expect(button().getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button());

    http.expectOne('/api/quotes').flush({ id: 7, author: 'Seneca', text: VALID_TEXT, ownerId: 'u1' });
    await fixture.whenStable();

    expect(document.activeElement).toBe(button());
  });

  it('a second submit while saving sends no second request', async () => {
    await fillValidAndSubmit();
    await submit();

    const reqs = http.match('/api/quotes');
    expect(reqs.length).toBe(1);
    reqs[0].flush({ id: 1, author: 'Seneca', text: VALID_TEXT, ownerId: 'u1' });
  });

  it('400 with errors.Author puts the server message on the Author field', async () => {
    await fillValidAndSubmit();

    http.expectOne('/api/quotes').flush(
      { title: 'Quote validation failed.', errors: { Author: ['Author must be between 2 and 100 characters.'] } },
      { status: 400, statusText: 'Bad Request' },
    );
    await fixture.whenStable();

    expect(root.querySelector('#quote-author-error')?.textContent).toContain(
      'Author must be between 2 and 100 characters.',
    );
    expect(author().getAttribute('aria-invalid')).toBe('true');
    expect(author().getAttribute('aria-describedby')).toBe('quote-author-hint quote-author-error');
    expect(document.activeElement).toBe(author());
    expect(button().getAttribute('aria-disabled')).toBeNull();
  });

  it('400 with an unknown key shows a form-level error', async () => {
    await fillValidAndSubmit();

    http.expectOne('/api/quotes').flush(
      { title: 'Quote validation failed.', errors: { Quote: ['Owner is required.'] } },
      { status: 400, statusText: 'Bad Request' },
    );
    await fixture.whenStable();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Owner is required.');
  });

  it('500 keeps the typed values and shows a form-level error', async () => {
    await fillValidAndSubmit();

    http.expectOne('/api/quotes').flush(null, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Could not save the quote. Try again.');
    expect(author().value).toBe('Seneca');
    expect(text().value).toBe(VALID_TEXT);
    expect(button().getAttribute('aria-disabled')).toBeNull();
  });

  it('401 logs out and emits sessionExpired', async () => {
    const auth = TestBed.inject(AuthService);
    auth.login('test@example.com', 'pw').subscribe();
    http
      .expectOne('/api/auth/login')
      .flush({ access_token: 'abc', refresh_token: 'r', expires_in: 900 });
    expect(auth.token()).toBe('abc');

    let expired = false;
    fixture.componentInstance.sessionExpired.subscribe(() => (expired = true));

    await fillValidAndSubmit();
    http.expectOne('/api/quotes').flush(null, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();

    expect(auth.token()).toBeNull();
    expect(expired).toBe(true);
  });
});
