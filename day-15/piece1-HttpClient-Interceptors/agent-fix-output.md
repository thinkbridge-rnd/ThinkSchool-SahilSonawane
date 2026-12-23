# Day 15 Task 1: The bug I caught + the agent's fix

## What I found (browser, row 4: API stopped)

With the API stopped, I clicked **Next →** in the quote list. In the Network tab:
- **3 attempts** (1 + 2 retries), so the retry policy worked
- every attempt came back **500**, with an **empty Response body**
- the list showed **"Could not load quotes. Something went wrong on the server. Try again."**

The 55 unit tests were green (54 at the time), and none of them used a real browser + dev server.

## The wrong assumption

The brief and the agent assumed **"API down = status 0 → Can't reach the server"**. That's only true
when the browser talks to the API directly. Here it doesn't:

```
browser ──/api──▶ Angular dev server (proxy.conf.json) ──▶ localhost:5115 (API, stopped)
```

When the API is down, the **dev-server proxy itself** answers **500 with an empty body**. The browser
never sees status 0, so the network rule never fired. The 500 fell into "other 5xx →
`SERVER_MESSAGE`", which told the user the **server** failed. But the server never received the request.

## My fix request to the agent

> With the API stopped, the list says "Something went wrong on the server", but the API was never reached:
> the dev proxy answered 500 with an empty body. My API always answers a real 5xx with ProblemDetails
> (contract test 6 proves it). Use that: a 5xx WITHOUT ProblemDetails means our API didn't answer, so
> show the network message. Keep a real ProblemDetails 5xx as a server error, and add tests for both.

## The agent's fix (`src/app/core/api-error.ts`)

```diff
-export const SERVER_MESSAGE = 'Something went wrong on the server. Try again.';
 ...
   } else if (status >= 500) {
-    message = SERVER_MESSAGE;
+    // My API ALWAYS answers a 5xx with ProblemDetails (ExceptionHandlingMiddleware,
+    // pinned by contract test 6). A 5xx WITHOUT it came from something in between:
+    // in dev, the Angular proxy answers 500 when the API is down. So the API itself
+    // was not reached; "server error" would blame a server that never got the request.
+    message = NETWORK_MESSAGE;
   } else {
```

`SERVER_MESSAGE` was removed: after the fix, no response from my API can lead to it.

### New tests (`src/app/core/api-error.spec.ts`)

```ts
it('5xx WITHOUT ProblemDetails (dev proxy 500, API down) → network message, not "server error"', () => {
  expect(toApiError(httpError(500, null)).message).toBe(NETWORK_MESSAGE);
  expect(toApiError(httpError(500, '')).message).toBe(NETWORK_MESSAGE);
  expect(toApiError(httpError(504, 'Error occurred while trying to proxy')).message).toBe(NETWORK_MESSAGE);
});

it('5xx WITH ProblemDetails (the API really answered) is still a server error, not a network one', () => {
  expect(toApiError(httpError(500, MIDDLEWARE_500_BODY)).message).not.toBe(NETWORK_MESSAGE);
});
```

`quote-detail.spec.ts` now expects "Can't reach the server." for a 500 without a body.

## Re-check after the fix

- `npm test`: **55 passed** (54 + 2 new − 1 replaced). `npm run test:contract`: **6 passed**.
- Browser, API stopped: still **3 attempts** (retrying is still right, since the API may come back), and
  the list now shows **"Could not load quotes. Can't reach the server. Check your connection and try
  again."**

## Why this counts as a contract lesson

The fix is only safe **because of the Phase-1 characterization test**: contract test 6 proved that my
API's own 5xx always carries `application/problem+json`. Without that test, telling "the API failed"
apart from "something in front of the API failed" would be a guess.
