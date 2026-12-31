using Azure.Messaging.ServiceBus;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using QuotesApi.Data;

namespace QuotesApi.BackgroundJobs;

// Shared by both workers: runs the work once per message, even when Service Bus
// delivers the same message more than once.
public class IdempotentHandler(
    IServiceScopeFactory scopeFactory,
    ILogger<IdempotentHandler> logger)
{
    public async Task HandleAsync(
        string consumerName,
        ProcessMessageEventArgs args,
        Func<QuoteCreatedEvent, CancellationToken, Task> doWork)
    {
        var message = args.Message;

        try
        {
            var isNew = await ProcessOnceAsync(
                consumerName, message, doWork, args.CancellationToken);

            if (!isNew)
                logger.LogInformation(
                    "[{Consumer}] Duplicate {MessageId} skipped",
                    consumerName, message.MessageId);

            // Done (now or earlier): remove the message from the subscription.
            await args.CompleteMessageAsync(message);
        }
        catch (Exception exception)
        {
            logger.LogWarning(
                "[{Consumer}] Attempt {DeliveryCount} failed for {MessageId}: {Reason}",
                consumerName, message.DeliveryCount, message.MessageId, exception.Message);

            // Make it available again. After the subscription's max delivery
            // count (3), Service Bus moves it to the dead-letter queue.
            await args.AbandonMessageAsync(message);
        }
    }

    // Returns false when this consumer has already handled the message.
    private async Task<bool> ProcessOnceAsync(
        string consumerName,
        ServiceBusReceivedMessage message,
        Func<QuoteCreatedEvent, CancellationToken, Task> doWork,
        CancellationToken cancellationToken)
    {
        // A poison message fails here, on every attempt.
        var quoteCreated = ReadAndValidate(message);

        // The workers are singletons and DbContext is scoped: one scope per message.
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        await using var transaction =
            await db.Database.BeginTransactionAsync(cancellationToken);

        db.ProcessedMessages.Add(new ProcessedMessage
        {
            ConsumerName = consumerName,
            MessageId = message.MessageId,
            ProcessedAtUtc = DateTime.UtcNow
        });

        try
        {
            // Save the ID BEFORE the work. The primary key lets only one
            // consumer in, even if two receive the message at the same moment.
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException exception) when (IsDuplicateKey(exception))
        {
            return false;
        }

        // If the work fails, the transaction is rolled back and the ID is
        // removed, so the retry is not mistaken for a duplicate.
        await doWork(quoteCreated, cancellationToken);

        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    private static QuoteCreatedEvent ReadAndValidate(ServiceBusReceivedMessage message)
    {
        if (string.IsNullOrWhiteSpace(message.MessageId))
            throw new InvalidOperationException("The message has no MessageId.");

        // Throws JsonException when the body is not valid JSON.
        var quoteCreated = message.Body.ToObjectFromJson<QuoteCreatedEvent>();

        if (quoteCreated is null
            || quoteCreated.QuoteId <= 0
            || string.IsNullOrWhiteSpace(quoteCreated.UserId))
        {
            throw new InvalidOperationException("Invalid QuoteId or UserId.");
        }

        return quoteCreated;
    }

    // SQL Server: 2627 = primary key/unique constraint, 2601 = unique index.
    private static bool IsDuplicateKey(DbUpdateException exception) =>
        exception.InnerException is SqlException { Number: 2627 or 2601 };
}
