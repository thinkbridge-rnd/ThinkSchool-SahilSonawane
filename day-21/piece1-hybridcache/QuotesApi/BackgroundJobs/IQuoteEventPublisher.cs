namespace QuotesApi.BackgroundJobs;

// created an interface.
public interface IQuoteEventPublisher
{
    Task PublishAsync(QuoteCreatedEvent quoteCreated, CancellationToken cancellationToken);
}
