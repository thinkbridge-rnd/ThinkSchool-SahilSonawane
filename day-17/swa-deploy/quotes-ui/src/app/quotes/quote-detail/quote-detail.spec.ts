import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { problemDetailsInterceptor } from '../../core/http/problem-details.interceptor';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Quote } from '../quote';
import { QuoteDetail } from './quote-detail';

const quote1: Quote = { id: 1, author: 'Mark Twain', text: 'Quote number one.', ownerId: 'u1' };
const quote2: Quote = { id: 2, author: 'Ada Lovelace', text: 'Quote number two.', ownerId: 'u2' };

describe('QuoteDetail', () => {
  let fixture: ComponentFixture<QuoteDetail>;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [QuoteDetail],
      // Same error interceptor as the app, so the component receives an ApiError here too.
      providers: [provideHttpClient(withInterceptors([problemDetailsInterceptor])), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(QuoteDetail);
    http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();
  });

  afterEach(() => {
    http.verify();
  });

  async function select(id: number | null): Promise<void> {
    fixture.componentRef.setInput('quoteId', id);
    await fixture.whenStable();
  }

  function text(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  it('asks the user to select a quote when nothing is selected', () => {
    expect(text()).toContain('Select a quote');
  });

  it('shows the quote on 200', async () => {
    await select(1);
    expect(text()).toContain('Loading quote #1');

    http.expectOne('/api/quotes/1').flush(quote1);
    await fixture.whenStable();

    expect(text()).toContain('Mark Twain');
    expect(text()).toContain('Quote number one.');
    expect(text()).toContain('#1');
  });

  it('shows "Quote not found" on 404', async () => {
    await select(99);

    http.expectOne('/api/quotes/99').flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();

    expect(text()).toContain('Quote not found');
  });

  it('shows the friendly ApiError message on other errors', async () => {
    await select(1);

    http.expectOne('/api/quotes/1').flush(null, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(text()).toContain('Could not load the quote');
    // 500 with no ProblemDetails body = the API wasn't reached (e.g. dev proxy, API down).
    expect(text()).toContain("Can't reach the server.");
  });

  it('"Try again" after an error sends a new request and shows the quote', async () => {
    await select(1);
    http.expectOne('/api/quotes/1').flush(null, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    expect(text()).toContain('Could not load the quote');

    const button = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find(b => b.textContent?.includes('Try again'));
    expect(button).toBeDefined();
    button?.click();
    await fixture.whenStable();

    http.expectOne('/api/quotes/1').flush(quote1);
    await fixture.whenStable();

    expect(text()).toContain('Quote number one.');
    expect(text()).not.toContain('Could not load the quote');
  });

  it('race: the latest selection wins even if an older response arrives late', async () => {
    await select(1);
    const req1 = http.expectOne('/api/quotes/1');

    await select(2);
    const req2 = http.expectOne('/api/quotes/2');

    // switchMap dropped the stale request the moment 2 was selected.
    expect(req1.cancelled).toBe(true);

    req2.flush(quote2);
    await fixture.whenStable();
    expect(text()).toContain('Quote number two.');

    // Answer 1 late: there is no subscriber left, so it cannot reach the view.
    expect(() => req1.flush(quote1)).toThrow();
    await fixture.whenStable();

    expect(text()).toContain('Ada Lovelace');
    expect(text()).toContain('Quote number two.');
    expect(text()).not.toContain('Quote number one.');
  });
});
