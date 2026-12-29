using Azure.Messaging.ServiceBus;

namespace QuotesApi.BackgroundJobs;

// Sends one message to the topic. The topic gives every subscription a copy.
public class ServiceBusQuoteEventPublisher(
    ServiceBusClient client,
    ILogger<ServiceBusQuoteEventPublisher> logger) : IQuoteEventPublisher
{
    public const string TopicName = "quote-events";

    // One sender is reused for the whole app; it is safe for parallel requests.
    private readonly ServiceBusSender _sender = client.CreateSender(TopicName);

    public async Task PublishAsync(
        QuoteCreatedEvent quoteCreated, CancellationToken cancellationToken)
    {
        var message = new ServiceBusMessage(BinaryData.FromObjectAsJson(quoteCreated))
        {
            // The idempotency key. Built from the quote ID, so publishing the
            // same event again gives the same key. A random ID would not.
            MessageId = $"quote-created-{quoteCreated.QuoteId}",
            ContentType = "application/json"
        };

        await _sender.SendMessageAsync(message, cancellationToken);

        logger.LogInformation("Published {MessageId}", message.MessageId);
    }
}
