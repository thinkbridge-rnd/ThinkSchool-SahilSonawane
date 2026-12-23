import { HttpErrorResponse } from '@angular/common/http';

export const NETWORK_MESSAGE = "Can't reach the server. Check your connection and try again.";
export const NOT_FOUND_MESSAGE = 'Not found.';

// The one error type components see. problemDetailsInterceptor turns every
// HttpErrorResponse into this, so no component parses response bodies itself.
export class ApiError extends Error {
  constructor(
    readonly status: number, // 0 = network error (no response)
    readonly title: string,
    readonly fieldErrors: Record<string, string[]>, // ValidationProblemDetails.errors, keys as sent
    message: string, // friendly, user-facing text
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// RFC 9457 ProblemDetails, plus the "errors" of ValidationProblemDetails.
interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  errors?: Record<string, string[]>;
}

function asProblemDetails(body: unknown): ProblemDetails | null {
  if (body !== null && typeof body === 'object' && ('title' in body || 'errors' in body)) {
    return body as ProblemDetails;
  }
  return null;
}

// My API sends EVERY pagination key, even the valid one, with an empty array:
// { page: ["Page must be at least 1."], size: [] }  (pinned by the contract test).
// So "the first message" must skip empty arrays.
function firstFieldMessage(errors: Record<string, string[]>): string | undefined {
  return Object.values(errors).find(messages => messages.length > 0)?.[0];
}

export function toApiError(err: HttpErrorResponse): ApiError {
  const status = err.status;

  if (status === 0) {
    return new ApiError(0, 'Network error', {}, NETWORK_MESSAGE);
  }

  const problem = asProblemDetails(err.error);
  const title = problem?.title ?? `HTTP ${status}`;
  const fieldErrors = problem?.errors ?? {};

  let message: string;
  if (problem?.errors) {
    message = firstFieldMessage(problem.errors) ?? title;
  } else if (problem) {
    message = problem.detail ?? title;
  } else if (status === 404) {
    message = NOT_FOUND_MESSAGE; // my API's 404 has an empty body
  } else if (status >= 500) {
    // My API ALWAYS answers a 5xx with ProblemDetails (ExceptionHandlingMiddleware,
    // pinned by contract test 6). A 5xx WITHOUT it came from something in between:
    // in dev, the Angular proxy answers 500 when the API is down. So the API itself
    // was not reached; "server error" would blame a server that never got the request.
    message = NETWORK_MESSAGE;
  } else {
    message = title;
  }

  return new ApiError(status, title, fieldErrors, message);
}
