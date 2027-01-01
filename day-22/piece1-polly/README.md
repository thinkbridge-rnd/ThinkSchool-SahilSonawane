# Day 22: Resilience with Polly

The API's outbound HTTP dependency is **Entra ID**: it downloads the signing keys used to check login tokens. That call
now goes through a Polly pipeline with a bulkhead, timeouts, retry with backoff, and a circuit breaker.

```
bulkhead (10) -> total timeout (10 s) -> retry (3x, backoff + jitter) -> circuit breaker -> attempt timeout (3 s) -> HTTP
```

The retry, circuit breaker and timeouts existed from Day 11. This task added the missing parts and the proof of recovery.

| File | Change |
|---|---|
| `QuotesApi/Extensions/ResilienceExtensions.cs` | Bulkhead; retry for safe methods only; log line for attempt timeouts |
| `QuotesApi/Options/HttpResilienceOptions.cs` | New setting: `BulkheadLimit = 10` |
| `Quotes.Tests.Unit/Resilience/EntraMetadataResilienceTests.cs` | Copied from Day 12, plus 4 new tests |

The API is a copy of `day-21/piece1-hybridcache`. No new packages.

## The pipeline

| Strategy | Setting | Why it is in this position |
|---|---|---|
| Bulkhead | 10 calls at once, no queue | Outermost: a rejected call is not retried or counted as a failure of the service |
| Total timeout | 10 s | Covers every attempt and every wait |
| Retry | 3 retries, about 1 s, 2 s, 4 s, with jitter | Outside the breaker, so an open circuit ends the retries |
| Circuit breaker | Opens when 50% fail, with at least 5 attempts in 30 s; stays open for 30 s | Inside the retry, so it counts every attempt |
| Attempt timeout | 3 s | Innermost: one stuck attempt is cut off and retried |

**Idempotent calls only:** `DisableForUnsafeHttpMethods()` turns off retries for methods such as `POST`. The first attempt
may have worked even though its response was lost, so repeating it could do the work twice.

## Proof: the circuit opens, then recovers

Real output of `CircuitBreaker_OpensThenHalfOpensAndRecovers`. The number is how many calls reached the service.

```
-- CLOSED: request 1 fails, with 3 retries (calls that reached the service: 4)
     07:51:09.573 [Warning] entra-metadata: retry 1 of 3 after 503 ServiceUnavailable; waiting 13 ms
     07:51:09.588 [Warning] entra-metadata: retry 2 of 3 after 503 ServiceUnavailable; waiting 13 ms
     07:51:09.604 [Warning] entra-metadata: retry 3 of 3 after 503 ServiceUnavailable; waiting 24 ms
-- Request 2: the 5th failure opens the circuit (calls that reached the service: 5)
     07:51:09.637 [Error] entra-metadata: circuit OPENED for 1 s after 503 ServiceUnavailable
     07:51:09.637 [Warning] entra-metadata: retry 1 of 3 after 503 ServiceUnavailable; waiting 7 ms
-- OPEN: request 3 is rejected without a network call (calls that reached the service: 5)
-- The service is repaired and the break time is over (calls that reached the service: 5)
-- HALF-OPEN: the trial request works (calls that reached the service: 6)
     07:51:10.865 [Information] entra-metadata: circuit half-open, trying one call
     07:51:10.882 [Information] entra-metadata: circuit closed again
-- CLOSED: requests work normally again (calls that reached the service: 7)
```

The count stays at 5 while the circuit is open: the failing service gets no calls. The circuit goes half-open on the
first request after the break, not by itself.

## Other tests

All 9 tests pass: 5 from Day 11 and 4 new ones.

| New test | Result |
|---|---|
| The trial request fails | The circuit opens again after one call |
| 15 calls at once | 10 run, 5 are rejected; no retries, and the circuit stays closed |
| The 10 calls end | A new call is accepted |
| `POST` gets a 503 | Sent once, not retried |

The Day 11 tests cover the retry, the circuit opening, the total timeout, and that the real login setup uses this pipeline.

## Limits

- **The network is fake in these tests.** They run the app's real pipeline and registration, but a fake handler answers
  instead of Entra ID. They show how the pipeline behaves, not a real outage.
- **The tests use shorter times:** a 1-second break instead of 30, and a 10 ms first retry delay instead of 1 second.
- **Not tested:** an attempt timeout followed by a retry.
- **Each app copy has its own circuit and bulkhead.** With three copies, up to 30 calls can run at once.
- **The settings are starting values,** not based on measured traffic.

## Run it

The tests need no Docker, Redis or Azure.

```powershell
cd C:\Thinkschool\day-22\piece1-polly\Quotes.Tests.Unit
dotnet test --logger "console;verbosity=detailed"
```
