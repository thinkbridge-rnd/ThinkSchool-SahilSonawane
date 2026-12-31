using Azure.Messaging.ServiceBus;

namespace QuotesApi.BackgroundJobs;

// Reads the email-notifications subscription. Run the app twice and both copies
// compete for messages: each message normally goes to only one of them.
public class QuoteEmailWorker(
    ServiceBusClient client,
    IdempotentHandler handler,
    ILogger<QuoteEmailWorker> logger) : BackgroundService
{
    private const string Subscription = "email-notifications";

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
            handler.HandleAsync(Subscription, args, SendEmailAsync);

        // Runs for Service Bus problems: no access, connection lost, lock lost.
        processor.ProcessErrorAsync += args =>
        {
            logger.LogError(
                args.Exception, "Service Bus error in {Subscription}", Subscription);
            return Task.CompletedTask;
        };

        await processor.StartProcessingAsync(stoppingToken);
        logger.LogInformation("Email worker started");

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
        logger.LogInformation("Email worker stopped");
    }

    private async Task SendEmailAsync(
        QuoteCreatedEvent quoteCreated, CancellationToken cancellationToken)
    {
        // Simulates a slow email service. No real email is sent.
        await Task.Delay(TimeSpan.FromSeconds(2), cancellationToken);

        logger.LogInformation(
            "Email sent for quote {QuoteId} to user {UserId}",
            quoteCreated.QuoteId, quoteCreated.UserId);
    }
}
