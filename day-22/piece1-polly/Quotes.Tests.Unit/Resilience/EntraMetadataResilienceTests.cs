using System.Diagnostics;
using System.Net;
using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using Microsoft.Extensions.Options;
using Polly.CircuitBreaker;
using Polly.RateLimiting;
using Polly.Timeout;
using QuotesApi.Authentication;
using QuotesApi.Extensions;
using Xunit.Abstractions;

namespace Quotes.Tests.Unit.Resilience;

// The resilience pipeline on the "entra-metadata" HttpClient, tested through
// the app's REAL registrations (AddEntraMetadataHttpClient, AddJwtAuthentication).
// Only the network is replaced: a fake primary handler answers instead of
// login.microsoftonline.com, so transient failures can be forced on purpose.
// Retry delays are shortened through configuration so the tests run fast;
// the production defaults are in HttpResilienceOptions.
//
// Run with detailed output to see the retry log lines:
//   dotnet test --filter "FullyQualifiedName~EntraMetadataResilienceTests" --logger "console;verbosity=detailed"
public sealed class EntraMetadataResilienceTests(ITestOutputHelper output)
{
    private const string TenantId = "11111111-1111-1111-1111-111111111111";
    private const string Authority = $"https://login.microsoftonline.com/{TenantId}/v2.0";
    private const string MetadataUrl = $"{Authority}/.well-known/openid-configuration";
    private const string JwksUrl = $"https://login.microsoftonline.com/{TenantId}/discovery/v2.0/keys";

    [Fact]
    public async Task TransientFailures_AreRetriedAndEachRetryIsLogged()
    {
        // Two 503s, then success.
        var network = new FakeNetwork((_, call) =>
            call <= 2 ? Status(HttpStatusCode.ServiceUnavailable) : Json("{}"));
        using var provider = BuildProvider(network);

        var response = await CreateClient(provider).GetAsync(MetadataUrl);

        PrintLogs(provider);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        network.Calls.Should().Be(3, "1 first attempt + 2 retries");

        var retries = RetryLogs(provider);
        retries.Should().HaveCount(2);
        retries.Should().AllSatisfy(r => r.Level.Should().Be(LogLevel.Warning));
        retries[0].Message.Should().Contain("retry 1 of 3").And.Contain("503 ServiceUnavailable");
        retries[1].Message.Should().Contain("retry 2 of 3").And.Contain("503 ServiceUnavailable");
    }

    [Fact]
    public async Task JwtBearer_DownloadsEntraMetadataThroughTheResilientClient()
    {
        // The first metadata download fails with 503; the retry gets the
        // metadata, then the signing keys are downloaded.
        var metadataCalls = 0;
        var network = new FakeNetwork((request, _) =>
        {
            var url = request.RequestUri!.ToString();
            if (url == MetadataUrl)
                return ++metadataCalls == 1
                    ? Status(HttpStatusCode.ServiceUnavailable)
                    : Json($$"""{"issuer":"{{Authority}}","jwks_uri":"{{JwksUrl}}"}""");
            if (url == JwksUrl)
                return Json("""{"keys":[]}""");
            return Status(HttpStatusCode.NotFound);
        });
        using var provider = BuildProvider(network);

        // The same JwtBearerOptions the "EntraJwt" scheme uses at runtime.
        var jwtOptions = provider
            .GetRequiredService<IOptionsMonitor<JwtBearerOptions>>()
            .Get(AuthSchemeSelector.EntraJwtScheme);

        var configuration = await jwtOptions.ConfigurationManager!
            .GetConfigurationAsync(CancellationToken.None);

        PrintLogs(provider);
        configuration.Issuer.Should().Be(Authority);
        metadataCalls.Should().Be(2, "the 503 was retried");
        RetryLogs(provider).Should().ContainSingle()
            .Which.Message.Should().Contain("retry 1 of 3").And.Contain("503 ServiceUnavailable");
    }

    [Fact]
    public async Task PersistentFailure_IsReturnedNotSwallowed_AfterThreeLoggedRetries()
    {
        var network = new FakeNetwork((_, _) => Status(HttpStatusCode.ServiceUnavailable));
        using var provider = BuildProvider(network);

        var response = await CreateClient(provider).GetAsync(MetadataUrl);

        PrintLogs(provider);
        // The caller still sees the failure (JwtBearer then rejects the token
        // and logs it); nothing pretends the call succeeded.
        response.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);
        network.Calls.Should().Be(4, "1 first attempt + 3 retries");
        RetryLogs(provider).Select(r => r.Message).Should().SatisfyRespectively(
            first => first.Should().Contain("retry 1 of 3"),
            second => second.Should().Contain("retry 2 of 3"),
            third => third.Should().Contain("retry 3 of 3"));
    }

    [Fact]
    public async Task CircuitBreaker_OpensAfterRepeatedFailures_AndThenFailsFastWithoutCallingEntra()
    {
        var network = new FakeNetwork((_, _) => Status(HttpStatusCode.ServiceUnavailable));
        using var provider = BuildProvider(network);
        var client = CreateClient(provider);

        // First call: 4 failed attempts. Not enough calls yet to open (minimum 5).
        (await client.GetAsync(MetadataUrl)).StatusCode
            .Should().Be(HttpStatusCode.ServiceUnavailable);
        network.Calls.Should().Be(4);

        // Second call: the 5th failure opens the circuit; the call fails fast.
        await client.Invoking(c => c.GetAsync(MetadataUrl))
            .Should().ThrowAsync<BrokenCircuitException>();
        network.Calls.Should().Be(5);

        // Third call: the circuit is open, so Entra is not called at all.
        await client.Invoking(c => c.GetAsync(MetadataUrl))
            .Should().ThrowAsync<BrokenCircuitException>();
        network.Calls.Should().Be(5, "an open circuit fails fast without a network call");

        PrintLogs(provider);
        ResilienceLogs(provider).Should().Contain(r =>
            r.Level == LogLevel.Error && r.Message.Contains("circuit OPENED"));
    }

    [Fact]
    public async Task TotalTimeout_StopsAHangingCall_AndIsLogged()
    {
        // Entra never answers. Total timeout shortened to 300 ms for the test
        // (production: 10 s); the attempt timeout is longer, so the TOTAL fires.
        var network = new FakeNetwork(async (_, _, cancellationToken) =>
        {
            await Task.Delay(Timeout.Infinite, cancellationToken);
            return Status(HttpStatusCode.OK);
        });
        using var provider = BuildProvider(network, new()
        {
            ["HttpResilience:TotalTimeout"] = "00:00:00.300",
            ["HttpResilience:AttemptTimeout"] = "00:00:05"
        });

        var stopwatch = Stopwatch.StartNew();
        await CreateClient(provider).Invoking(c => c.GetAsync(MetadataUrl))
            .Should().ThrowAsync<TimeoutRejectedException>();
        stopwatch.Stop();

        PrintLogs(provider);
        stopwatch.Elapsed.Should().BeLessThan(TimeSpan.FromSeconds(3));
        ResilienceLogs(provider).Should().Contain(r =>
            r.Level == LogLevel.Error && r.Message.Contains("total timeout"));
    }

    // Day 22: the full cycle. Closed -> open -> half-open -> closed.
    [Fact]
    public async Task CircuitBreaker_OpensThenHalfOpensAndRecovers()
    {
        var healthy = false;
        var network = new FakeNetwork((_, _) =>
            Status(healthy ? HttpStatusCode.OK : HttpStatusCode.ServiceUnavailable));
        using var provider = BuildProvider(network, new()
        {
            ["HttpResilience:BreakDuration"] = "00:00:01"
        });
        var client = CreateClient(provider);

        await client.GetAsync(MetadataUrl);
        Step(provider, network, "CLOSED: request 1 fails, with 3 retries");

        await client.Invoking(c => c.GetAsync(MetadataUrl))
            .Should().ThrowAsync<BrokenCircuitException>();
        Step(provider, network, "Request 2: the 5th failure opens the circuit");

        await client.Invoking(c => c.GetAsync(MetadataUrl))
            .Should().ThrowAsync<BrokenCircuitException>();
        Step(provider, network, "OPEN: request 3 is rejected without a network call");
        network.Calls.Should().Be(5);

        healthy = true;
        await Task.Delay(TimeSpan.FromMilliseconds(1200));
        Step(provider, network, "The service is repaired and the break time is over");

        (await client.GetAsync(MetadataUrl)).StatusCode.Should().Be(HttpStatusCode.OK);
        Step(provider, network, "HALF-OPEN: the trial request works");

        (await client.GetAsync(MetadataUrl)).StatusCode.Should().Be(HttpStatusCode.OK);
        Step(provider, network, "CLOSED: requests work normally again");

        network.Calls.Should().Be(7);
        CircuitLogs(provider).Should().SatisfyRespectively(
            first => first.Should().Contain("circuit OPENED"),
            second => second.Should().Contain("circuit half-open"),
            third => third.Should().Contain("circuit closed"));
    }

    [Fact]
    public async Task CircuitBreaker_OpensAgain_WhenTheTrialRequestFails()
    {
        var network = new FakeNetwork((_, _) => Status(HttpStatusCode.ServiceUnavailable));
        using var provider = BuildProvider(network, new()
        {
            ["HttpResilience:BreakDuration"] = "00:00:01"
        });
        var client = CreateClient(provider);

        await client.GetAsync(MetadataUrl);
        await client.Invoking(c => c.GetAsync(MetadataUrl))
            .Should().ThrowAsync<BrokenCircuitException>();
        Step(provider, network, "OPEN after 5 failures");

        await Task.Delay(TimeSpan.FromMilliseconds(1200));
        await client.Invoking(c => c.GetAsync(MetadataUrl))
            .Should().ThrowAsync<BrokenCircuitException>();
        Step(provider, network, "The trial request fails, so the circuit opens again");

        network.Calls.Should().Be(6, "only one trial request got through");
        CircuitLogs(provider).Should().SatisfyRespectively(
            first => first.Should().Contain("circuit OPENED"),
            second => second.Should().Contain("circuit half-open"),
            third => third.Should().Contain("circuit OPENED"));
    }

    [Fact]
    public async Task Bulkhead_Runs10CallsAtOnce_AndRejectsTheRest()
    {
        // Every call waits here until the test releases it.
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var network = new FakeNetwork(async (_, _, cancellationToken) =>
        {
            await release.Task.WaitAsync(cancellationToken);
            return Status(HttpStatusCode.OK);
        });
        using var provider = BuildProvider(network);
        var client = CreateClient(provider);

        async Task<string> CallAsync()
        {
            try
            {
                return (await client.GetAsync(MetadataUrl)).StatusCode.ToString();
            }
            catch (RateLimiterRejectedException)
            {
                return "rejected";
            }
        }

        var calls = Enumerable.Range(0, 15).Select(_ => CallAsync()).ToList();
        Step(provider, network, "15 calls at once: 10 are running, 5 are rejected");

        release.SetResult();
        var results = await Task.WhenAll(calls);

        results.Count(r => r == "OK").Should().Be(10);
        results.Count(r => r == "rejected").Should().Be(5);
        network.Calls.Should().Be(10);
        RetryLogs(provider).Should().BeEmpty("a rejected call is not retried");
        CircuitLogs(provider).Should().BeEmpty("a rejected call is not a failure of the service");

        (await CallAsync()).Should().Be("OK");
        Step(provider, network, "The 10 calls ended, so a new call is accepted");
    }

    [Fact]
    public async Task Post_IsNotRetried()
    {
        var network = new FakeNetwork((_, _) => Status(HttpStatusCode.ServiceUnavailable));
        using var provider = BuildProvider(network);

        var response = await CreateClient(provider).PostAsync(MetadataUrl, content: null);
        Step(provider, network, "POST fails and is not repeated");

        response.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);
        network.Calls.Should().Be(1);
        RetryLogs(provider).Should().BeEmpty();
    }

    // ---- helpers ----

    private int _printed;

    // Prints what just happened, then the log lines written since the last step.
    private void Step(IServiceProvider provider, FakeNetwork network, string text)
    {
        output.WriteLine($"-- {text} (calls that reached the service: {network.Calls})");

        foreach (var record in ResilienceLogs(provider).Skip(_printed).ToList())
        {
            output.WriteLine($"     {record.Timestamp:HH:mm:ss.fff} [{record.Level}] {record.Message}");
            _printed++;
        }
    }

    private static IReadOnlyList<string> CircuitLogs(IServiceProvider provider) =>
        ResilienceLogs(provider)
            .Select(r => r.Message)
            .Where(m => m.Contains(": circuit "))
            .ToList();

    private static ServiceProvider BuildProvider(
        FakeNetwork network,
        Dictionary<string, string?>? overrides = null)
    {
        var settings = new Dictionary<string, string?>
        {
            ["Entra:TenantId"] = TenantId,
            ["Entra:ClientId"] = "22222222-2222-2222-2222-222222222222",
            // Fast retries for tests: ~10 ms, 20 ms, 40 ms instead of 1 s, 2 s, 4 s.
            ["HttpResilience:RetryBaseDelay"] = "00:00:00.010"
        };
        if (overrides is not null)
            foreach (var (key, value) in overrides)
                settings[key] = value;

        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(settings)
            .Build();

        var services = new ServiceCollection();
        services.AddSingleton<IConfiguration>(configuration);
        services.AddLogging(logging => logging
            .SetMinimumLevel(LogLevel.Debug)
            .AddFakeLogging());

        // The app's real registrations. AddJwtAuthentication also registers
        // the "entra-metadata" client with its resilience handler.
        services.AddQuotesOptions(configuration);
        services.AddJwtAuthentication();

        // Only the network is faked: the resilience handler stays on top.
        services.AddHttpClient(ResilienceExtensions.EntraMetadataClient)
            .ConfigurePrimaryHttpMessageHandler(() => network);

        return services.BuildServiceProvider();
    }

    private static HttpClient CreateClient(IServiceProvider provider) =>
        provider.GetRequiredService<IHttpClientFactory>()
            .CreateClient(ResilienceExtensions.EntraMetadataClient);

    private static IReadOnlyList<FakeLogRecord> ResilienceLogs(IServiceProvider provider) =>
        provider.GetFakeLogCollector().GetSnapshot()
            .Where(r => r.Category == ResilienceExtensions.LogCategory)
            .ToList();

    private static IReadOnlyList<FakeLogRecord> RetryLogs(IServiceProvider provider) =>
        ResilienceLogs(provider).Where(r => r.Message.Contains(": retry ")).ToList();

    // Writes the resilience log lines to the test output (visible with
    // --logger "console;verbosity=detailed").
    private void PrintLogs(IServiceProvider provider)
    {
        foreach (var record in ResilienceLogs(provider))
            output.WriteLine($"[{record.Level}] {record.Category}: {record.Message}");
    }

    private static HttpResponseMessage Status(HttpStatusCode status) => new(status);

    private static HttpResponseMessage Json(string json) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(json, Encoding.UTF8, "application/json")
    };

    // Stands in for the network. Counts every request that reaches it, so the
    // tests can tell how many attempts the pipeline really made.
    private sealed class FakeNetwork : HttpMessageHandler
    {
        private readonly Func<HttpRequestMessage, int, CancellationToken, Task<HttpResponseMessage>> _respond;
        private int _calls;

        public FakeNetwork(Func<HttpRequestMessage, int, HttpResponseMessage> respond)
            : this((request, call, _) => Task.FromResult(respond(request, call))) { }

        public FakeNetwork(Func<HttpRequestMessage, int, CancellationToken, Task<HttpResponseMessage>> respond)
            => _respond = respond;

        public int Calls => _calls;

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var call = Interlocked.Increment(ref _calls);
            return _respond(request, call, cancellationToken);
        }
    }
}
