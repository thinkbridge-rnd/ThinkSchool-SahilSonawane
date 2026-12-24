import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { retry, throwError, timer } from 'rxjs';

// Only reads are safe to send twice. Retrying a POST that actually reached the
// server (and only the answer got lost) would create a duplicate quote.
const RETRYABLE_METHODS = ['GET', 'HEAD'];

// Exponential backoff: wait 300 ms before retry 1, 600 ms before retry 2.
export const RETRY_DELAYS_MS = [300, 600];

// Only failures that may go away on their own. A 4xx (400, 401, 403, 404)
// would get the same answer again, so it is never retried.
export function isTemporaryFailure(err: unknown): boolean {
  return (
    err instanceof HttpErrorResponse &&
    (err.status === 0 || err.status === 408 || err.status === 429 || err.status >= 500)
  );
}

export const retryInterceptor: HttpInterceptorFn = (req, next) => {
  if (!RETRYABLE_METHODS.includes(req.method)) {
    return next(req);
  }

  return next(req).pipe(
    retry({
      count: RETRY_DELAYS_MS.length,
      // retryCount starts at 1. Throwing here stops retrying and passes the error on.
      delay: (err, retryCount) =>
        isTemporaryFailure(err) ? timer(RETRY_DELAYS_MS[retryCount - 1]) : throwError(() => err),
    }),
  );
};
