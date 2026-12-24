import { HttpErrorResponse } from '@angular/common/http';
import { ApiError, NETWORK_MESSAGE, NOT_FOUND_MESSAGE, toApiError } from './api-error';

// Bodies copied from REAL responses pinned by contract/quotes-api.contract.spec.ts.
const PAGE_0_BODY = {
  type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
  title: 'Invalid pagination parameters.',
  status: 400,
  errors: { page: ['Page must be at least 1.'], size: [] },
  traceId: '00-abc-def-00',
};

const SIZE_101_BODY = {
  ...PAGE_0_BODY,
  errors: { page: [], size: ['Size must be between 1 and 100.'] },
};

const MIDDLEWARE_500_BODY = {
  status: 500,
  title: 'An unexpected error occurred.',
  detail: 'The server could not complete your request.',
  instance: '/api/quotes',
};

function httpError(status: number, error: unknown): HttpErrorResponse {
  return new HttpErrorResponse({ status, error, url: '/api/quotes' });
}

describe('toApiError', () => {
  it('page=0 ValidationProblemDetails → first non-empty field message', () => {
    const err = toApiError(httpError(400, PAGE_0_BODY));

    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
    expect(err.title).toBe('Invalid pagination parameters.');
    expect(err.message).toBe('Page must be at least 1.');
    expect(err.fieldErrors).toEqual({ page: ['Page must be at least 1.'], size: [] });
  });

  it('size=101: skips the EMPTY page: [] that comes first', () => {
    expect(toApiError(httpError(400, SIZE_101_BODY)).message).toBe('Size must be between 1 and 100.');
  });

  it('all field arrays empty → falls back to the title', () => {
    const body = { ...PAGE_0_BODY, errors: { page: [], size: [] } };
    expect(toApiError(httpError(400, body)).message).toBe('Invalid pagination parameters.');
  });

  it('ProblemDetails without errors (the middleware 500) → detail', () => {
    const err = toApiError(httpError(500, MIDDLEWARE_500_BODY));
    expect(err.status).toBe(500);
    expect(err.message).toBe('The server could not complete your request.');
    expect(err.fieldErrors).toEqual({});
  });

  it('404 with an empty body (my API) → "Not found."', () => {
    const err = toApiError(httpError(404, null));
    expect(err.status).toBe(404);
    expect(err.message).toBe(NOT_FOUND_MESSAGE);
  });

  // Bug caught in browser verification: with the API stopped, the Angular dev proxy
  // answered 500 (no ProblemDetails), and the user was told "Something went wrong
  // on the server" although the API was never reached.
  it('5xx WITHOUT ProblemDetails (dev proxy 500, API down) → network message, not "server error"', () => {
    expect(toApiError(httpError(500, null)).message).toBe(NETWORK_MESSAGE);
    expect(toApiError(httpError(500, '')).message).toBe(NETWORK_MESSAGE);
    expect(toApiError(httpError(504, 'Error occurred while trying to proxy')).message).toBe(NETWORK_MESSAGE);
  });

  it('5xx WITH ProblemDetails (the API really answered) is still a server error, not a network one', () => {
    expect(toApiError(httpError(500, MIDDLEWARE_500_BODY)).message).not.toBe(NETWORK_MESSAGE);
  });

  it('status 0 (no response) → network message', () => {
    const err = toApiError(new HttpErrorResponse({ status: 0, error: new ProgressEvent('error') }));
    expect(err.status).toBe(0);
    expect(err.message).toBe(NETWORK_MESSAGE);
  });

  it('401 with no body → "HTTP 401", status kept for callers to branch on', () => {
    const err = toApiError(httpError(401, null));
    expect(err.status).toBe(401);
    expect(err.message).toBe('HTTP 401');
  });
});
