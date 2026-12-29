namespace QuotesApi.BackgroundJobs;

public interface IQuoteEventPublisher
{
    Task PublishAsync(QuoteCreatedEvent quoteCreated, CancellationToken cancellationToken);
}
