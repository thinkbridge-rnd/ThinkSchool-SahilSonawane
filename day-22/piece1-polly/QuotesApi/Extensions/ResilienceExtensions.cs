using System.Threading.RateLimiting;
using Microsoft.Extensions.Http.Resilience;
using Microsoft.Extensions.Options;
using Polly;
using Polly.Timeout;
using QuotesApi.Options;

namespace QuotesApi.Extensions;

// Outgoing HTTP calls go through IHttpClientFactory with a Polly resilience
// pipeline (Microsoft.Extensions.Http.Resilience sits on top of Polly).
//
// The only outgoing HTTP call this API makes: JwtBearer's "EntraJwt" scheme
// downloads Entra ID's OpenID metadata and signing keys (JWKS) from
// login.microsoftonline.com. AuthenticationExtensions hands this client to
// JwtBearer as its Backchannel, so those downloads are retried, timed out and
// protected by a circuit breaker.
//
// Order matters: the FIRST strategy added is the OUTERMOST.
//
//   bulkhead (10) ─► total timeout (10 s) ─► retry (3x, exponential + jitter) ─► circuit breaker ─► attempt timeout (3 s) ─► HTTP
//
// - The bulkhead is outermost, so a rejected call is not retried and the
//   circuit breaker does not count it as a failure of the service.
// - The total timeout sits outside the retry, so 10 s covers every attempt and
//   every wait. (Added last, it would only limit each single attempt.)
// - The circuit breaker sits inside the retry, so every attempt counts
//   towards the failure ratio, and an open circuit stops the retries quickly.
// - The attempt timeout is innermost, so one hanging attempt is cut off and
//   retried instead of using up the whole 10 s.
public static class ResilienceExtensions
{
    public const string EntraMetadataClient = "entra-metadata";
    public const string PipelineName = "default";
    public const string LogCategory = "QuotesApi.Resilience";

    // Called by AddJwtAuthentication, because the EntraJwt scheme needs this
    // client: whoever registers the scheme gets the client too. Call it only
    // once; a second call would add a second resilience handler (double retries).
    public static IServiceCollection AddEntraMetadataHttpClient(
        this IServiceCollection services)
    {
        // Reads the "HttpResilience" section from the app's IConfiguration
        // (from DI). Missing section = the defaults in HttpResilienceOptions.
        services.AddOptions<HttpResilienceOptions>()
            .BindConfiguration(HttpResilienceOptions.SectionName);

        services.AddHttpClient(EntraMetadataClient, client =>
            {
                // The pipeline's total timeout is the real limit. HttpClient's
                // own timeout (100 s by default) would otherwise sit on top of
                // it and confuse which limit fired.
                client.Timeout = System.Threading.Timeout.InfiniteTimeSpan;
            })
            // JwtBearer keeps this HttpClient for the app's lifetime, so the
            // factory's handler rotation never happens for it. Recycling the
            // pooled connections every few minutes still picks up DNS changes.
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                PooledConnectionLifetime = TimeSpan.FromMinutes(5)
            })
            .AddResilienceHandler(PipelineName, (builder, context) =>
            {
                var options = context.ServiceProvider
                    .GetRequiredService<IOptions<HttpResilienceOptions>>().Value;
                var logger = context.ServiceProvider
                    .GetRequiredService<ILoggerFactory>()
                    .CreateLogger(LogCategory);

                var retryOptions = new HttpRetryStrategyOptions
                {
                    Name = "retry",
                    MaxRetryAttempts = options.MaxRetryAttempts,
                    BackoffType = DelayBackoffType.Exponential,
                    UseJitter = true,
                    Delay = options.RetryBaseDelay,
                    OnRetry = args =>
                    {
                        logger.LogWarning(
                            "{Client}: retry {RetryNumber} of {MaxRetries} after {Outcome}; waiting {DelayMs:F0} ms",
                            EntraMetadataClient,
                            args.AttemptNumber + 1,
                            options.MaxRetryAttempts,
                            Describe(args.Outcome),
                            args.RetryDelay.TotalMilliseconds);
                        return default;
                    }
                };

                // Never repeat POST, PUT, PATCH or DELETE: the first attempt may
                // have worked even though its response was lost.
                retryOptions.DisableForUnsafeHttpMethods();

                builder
                    // 0. Bulkhead: limits how many calls run at the same time, so
                    //    one slow service cannot use up all of the app's capacity.
                    .AddRateLimiter(new HttpRateLimiterStrategyOptions
                    {
                        Name = "bulkhead",
                        DefaultRateLimiterOptions = new ConcurrencyLimiterOptions
                        {
                            PermitLimit = options.BulkheadLimit,
                            QueueLimit = 0
                        },
                        OnRejected = _ =>
                        {
                            logger.LogWarning(
                                "{Client}: bulkhead full ({Limit} calls running), call rejected",
                                EntraMetadataClient, options.BulkheadLimit);
                            return default;
                        }
                    })
                    // 1. Total timeout: the whole call, all retries included.
                    .AddTimeout(new TimeoutStrategyOptions
                    {
                        Name = "total-timeout",
                        Timeout = options.TotalTimeout,
                        OnTimeout = args =>
                        {
                            logger.LogError(
                                "{Client}: gave up after the total timeout of {TimeoutMs} ms",
                                EntraMetadataClient, args.Timeout.TotalMilliseconds);
                            return default;
                        }
                    })
                    // 2. Retry transient failures: HttpRequestException, 5xx,
                    //    408, 429 and attempt timeouts (the library's default
                    //    rule). Every retry is logged.
                    .AddRetry(retryOptions)
                    // 3. Circuit breaker: stop calling a service that keeps
                    //    failing, so requests fail fast while it recovers.
                    .AddCircuitBreaker(new HttpCircuitBreakerStrategyOptions
                    {
                        Name = "circuit-breaker",
                        FailureRatio = options.FailureRatio,
                        SamplingDuration = options.SamplingDuration,
                        MinimumThroughput = options.MinimumThroughput,
                        BreakDuration = options.BreakDuration,
                        OnOpened = args =>
                        {
                            logger.LogError(
                                "{Client}: circuit OPENED for {BreakSeconds} s after {Outcome}",
                                EntraMetadataClient,
                                args.BreakDuration.TotalSeconds,
                                Describe(args.Outcome));
                            return default;
                        },
                        OnHalfOpened = _ =>
                        {
                            logger.LogInformation(
                                "{Client}: circuit half-open, trying one call",
                                EntraMetadataClient);
                            return default;
                        },
                        OnClosed = _ =>
                        {
                            logger.LogInformation(
                                "{Client}: circuit closed again",
                                EntraMetadataClient);
                            return default;
                        }
                    })
                    // 4. Attempt timeout: one slow attempt cannot use up the
                    //    whole budget; it is cut off and retried.
                    .AddTimeout(new TimeoutStrategyOptions
                    {
                        Name = "attempt-timeout",
                        Timeout = options.AttemptTimeout,
                        OnTimeout = args =>
                        {
                            logger.LogWarning(
                                "{Client}: attempt timed out after {TimeoutMs} ms",
                                EntraMetadataClient, args.Timeout.TotalMilliseconds);
                            return default;
                        }
                    });
            });

        return services;
    }

    // "503 ServiceUnavailable" or "HttpRequestException: <message>".
    private static string Describe(Outcome<HttpResponseMessage> outcome) =>
        outcome.Exception is { } exception
            ? $"{exception.GetType().Name}: {exception.Message}"
            : $"{(int)outcome.Result!.StatusCode} {outcome.Result.StatusCode}";
}
