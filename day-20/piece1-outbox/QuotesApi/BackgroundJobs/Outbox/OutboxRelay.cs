using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using QuotesApi.Data;

namespace QuotesApi.BackgroundJobs;

// Every 2 seconds: publishes the waiting outbox rows and marks them.
public class OutboxRelay(
    IServiceScopeFactory scopeFactory,
    IQuoteEventPublisher publisher,
    IConfiguration configuration,
    IHostEnvironment environment,
    ILogger<OutboxRelay> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        logger.LogInformation("Outbox relay started");

        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                try
                {
                    await PublishPendingAsync(stoppingToken);
                }
                catch (Exception exception) when (!stoppingToken.IsCancellationRequested)
                {
                    // E.g. Service Bus is down. The rows are still unpublished,
                    // so the next round tries them again.
                    logger.LogError(exception, "Outbox relay failed; will retry");
                }

                await Task.Delay(TimeSpan.FromSeconds(2), stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Normal shutdown, not an error.
        }

        logger.LogInformation("Outbox relay stopped");
    }

    private async Task PublishPendingAsync(CancellationToken cancellationToken)
    {
        // The relay is a singleton and DbContext is scoped: a new scope per round.
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        // The oldest events that are not published yet.
        var pending = await db.OutboxMessages
            .Where(m => m.PublishedAtUtc == null)
            .OrderBy(m => m.Id)
            .Take(20)
            .ToListAsync(cancellationToken);

        foreach (var row in pending)
        {
            var quoteCreated = JsonSerializer.Deserialize<QuoteCreatedEvent>(row.Payload)!;

            CrashIfAsked("BeforePublish");
            // Publish FIRST, mark second. The other way round, a crash in
            // between would lose the event. This way it is only sent twice, and
            // the consumers skip the second one (same MessageId).
            await publisher.PublishAsync(quoteCreated, cancellationToken);

            CrashIfAsked("AfterPublish");

            row.PublishedAtUtc = DateTime.UtcNow;
            await db.SaveChangesAsync(cancellationToken);

            logger.LogInformation("Outbox row {OutboxId} marked as published", row.Id);
        }
    }


    // Test only: kills the app at an exact point to prove no event is lost.
    // Example: dotnet run -- --Outbox:CrashAt=AfterPublish
    private void CrashIfAsked(string point)
    {
        if (!environment.IsDevelopment() || configuration["Outbox:CrashAt"] != point)
            return;

        logger.LogCritical("Simulated crash: {CrashPoint}", point);

        // Ends the process at once: no cleanup, no graceful shutdown.
        Environment.FailFast($"Simulated crash: {point}");
    }
}