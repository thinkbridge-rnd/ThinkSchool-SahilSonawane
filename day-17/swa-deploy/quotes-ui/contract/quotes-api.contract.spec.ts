import { describe, expect, it } from 'vitest';

// Characterization tests: they pin what my Week-1 API (day-5/piece6/QuotesApi)
// ACTUALLY returns today. If one fails after an API change, the contract the
// Angular app depends on has changed. Expected values come from real responses,
// not from what I'd like the API to return.

// Runs in Node (vitest.contract.config.ts); declared here so the editor doesn't
// need @types/node for this one line.
declare const process: { env: Record<string, string | undefined> };

const BASE_URL = process.env['API_BASE_URL'] ?? 'http://localhost:5115';

interface RawResponse {
  status: number;
  contentType: string;
  text: string;
}

async function get(path: string): Promise<RawResponse> {
  const response = await fetch(`${BASE_URL}${path}`, { headers: { Accept: 'application/json' } });
  return {
    status: response.status,
    contentType: response.headers.get('content-type') ?? '',
    text: await response.text(),
  };
}

describe('Week-1 API contract: GET /api/quotes', () => {
  it('1. page=1&size=10 → 200, array of { id, author, text, ownerId } and nothing else', async () => {
    const res = await get('/api/quotes?page=1&size=10');

    expect(res.status).toBe(200);
    expect(res.contentType).toContain('application/json');

    const quotes = JSON.parse(res.text) as Record<string, unknown>[];
    expect(Array.isArray(quotes)).toBe(true);
    expect(quotes.length).toBeGreaterThan(0); // needs the seeded dev data
    expect(quotes.length).toBeLessThanOrEqual(10);

    for (const quote of quotes) {
      expect(Object.keys(quote).sort()).toEqual(['author', 'id', 'ownerId', 'text']);
      expect(typeof quote['id']).toBe('number');
      expect(typeof quote['author']).toBe('string');
      expect(typeof quote['text']).toBe('string');
      expect(typeof quote['ownerId']).toBe('string');
    }
  });

  it('2. a page past the end → 200 []', async () => {
    const res = await get('/api/quotes?page=100000&size=10');

    expect(res.status).toBe(200);
    expect(JSON.parse(res.text)).toEqual([]);
  });

  it('3. page=0 → 400 ValidationProblemDetails, errors.size is present but EMPTY', async () => {
    const res = await get('/api/quotes?page=0&size=10');

    expect(res.status).toBe(400);
    expect(res.contentType).toContain('application/problem+json');

    const body = JSON.parse(res.text);
    expect(body.status).toBe(400);
    expect(body.title).toBe('Invalid pagination parameters.');
    expect(typeof body.type).toBe('string');
    expect(body.errors).toEqual({
      page: ['Page must be at least 1.'],
      size: [],
    });
    expect(typeof body.traceId).toBe('string');
  });

  it('4. size=101 → 400, errors.size names the max page size (100)', async () => {
    const res = await get('/api/quotes?page=1&size=101');

    expect(res.status).toBe(400);
    expect(res.contentType).toContain('application/problem+json');

    const body = JSON.parse(res.text);
    expect(body.title).toBe('Invalid pagination parameters.');
    expect(body.errors).toEqual({
      page: [],
      size: ['Size must be between 1 and 100.'],
    });
  });

  // SURPRISE found by this test (first run expected 400, got 500):
  // In Development, minimal APIs THROW BadHttpRequestException (status 400) when a
  // required parameter is missing. The API's ExceptionHandlingMiddleware catches
  // every exception and always answers 500, so a client mistake is reported as a
  // server error. Known API defect, pinned as-is (Development environment).
  // Client impact: a 5xx is retryable, so this GET would be retried for nothing.
  it('6. page missing → 500 ProblemDetails from ExceptionHandlingMiddleware (API defect, pinned)', async () => {
    const res = await get('/api/quotes?size=10');

    expect(res.status).toBe(500);
    expect(res.contentType).toContain('application/problem+json');

    const body = JSON.parse(res.text);
    expect(body).toMatchObject({
      status: 500,
      title: 'An unexpected error occurred.',
      detail: 'The server could not complete your request.',
      instance: '/api/quotes',
    });
    expect(body.errors).toBeUndefined();
  });
});

describe('Week-1 API contract: GET /api/quotes/{id}', () => {
  it('5. unknown id → 404 with an EMPTY body (not ProblemDetails)', async () => {
    const res = await get('/api/quotes/999999');

    expect(res.status).toBe(404);
    expect(res.text).toBe('');
  });
});
