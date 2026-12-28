namespace QuotesApi.BackgroundJobs;

public interface IQuoteJobQueue
{
    // Number of jobs still waiting.
    int Count { get; }

    // Called by the endpoint. Waits if the queue is full.
    ValueTask EnqueueAsync(QuoteCreatedJob job, CancellationToken cancellationToken);

    // Called by the worker. Waits if the queue is empty.
    ValueTask<QuoteCreatedJob> DequeueAsync(CancellationToken cancellationToken);
}
