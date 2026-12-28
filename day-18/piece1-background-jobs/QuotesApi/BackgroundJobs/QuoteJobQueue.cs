using System.Threading.Channels;

namespace QuotesApi.BackgroundJobs;

// In-memory queue: waiting jobs are lost when the app stops.
public class QuoteJobQueue : IQuoteJobQueue
{
    // At most 100 waiting jobs, so a traffic spike cannot use up the memory.
    private readonly Channel<QuoteCreatedJob> _channel =
        Channel.CreateBounded<QuoteCreatedJob>(new BoundedChannelOptions(100)
        {
            // When full, EnqueueAsync waits for a free place.
            FullMode = BoundedChannelFullMode.Wait,
            // Only one worker reads from the queue.
            SingleReader = true
        });

    public int Count => _channel.Reader.Count;

    public ValueTask EnqueueAsync(
        QuoteCreatedJob job, CancellationToken cancellationToken) =>
        _channel.Writer.WriteAsync(job, cancellationToken);

    public ValueTask<QuoteCreatedJob> DequeueAsync(
        CancellationToken cancellationToken) =>
        _channel.Reader.ReadAsync(cancellationToken);
}
