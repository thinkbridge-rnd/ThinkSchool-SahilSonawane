using Azure.Messaging.ServiceBus;

namespace QuotesApi.BackgroundJobs;

// Reads the quote-audit subscription. It gets its own copy of every message,
// so it does not depend on the email worker.
public class QuoteAuditWorker(
    ServiceBusClient client,
    IdempotentHandler handler,
    ILogger<QuoteAuditWorker> logger) : BackgroundService
{
    private const string Subscription = "quote-audit";

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await using var processor = client.CreateProcessor(
            ServiceBusQuoteEventPublisher.TopicName,
            Subscription,
            new ServiceBusProcessorOptions
            {
                // IdempotentHandler completes or abandons each message itself.
                AutoCompleteMessages = false,
                MaxConcurrentCalls = 1
            });

        // Runs for every message.
        processor.ProcessMessageAsync += args =>
            handler.HandleAsync(Subscription, args, WriteAuditAsync);

        // Runs for Service Bus problems: no access, connection lost, lock lost.
        processor.ProcessErrorAsync += args =>
        {
            logger.LogError(
                args.Exception, "Service Bus error in {Subscription}", Subscription);
            return Task.CompletedTask;
        };

        await processor.StartProcessingAsync(stoppingToken);
        logger.LogInformation("Audit worker started");

        try
        {
            // The processor works in the background; wait here until shutdown.
            await Task.Delay(Timeout.Infinite, stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Normal shutdown, not an error.
        }

        // Takes no new messages and waits for the current one to end.
        await processor.StopProcessingAsync(CancellationToken.None);
        logger.LogInformation("Audit worker stopped");
    }

    private Task WriteAuditAsync(
        QuoteCreatedEvent quoteCreated, CancellationToken cancellationToken)
    {
        // Simulated: a log line instead of a real audit table.
        logger.LogInformation(
            "Audit: quote {QuoteId} was created by user {UserId}",
            quoteCreated.QuoteId, quoteCreated.UserId);

        return Task.CompletedTask;
    }
}
