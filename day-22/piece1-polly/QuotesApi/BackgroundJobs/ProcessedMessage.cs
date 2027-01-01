namespace QuotesApi.BackgroundJobs;

// One row = "this consumer has handled this message".
// The primary key is ConsumerName + MessageId (see AppDbContext), because both
// subscriptions receive the same MessageId and each must handle it once.
public class ProcessedMessage
{
    public required string ConsumerName { get; init; }

    public required string MessageId { get; init; }

    public DateTime ProcessedAtUtc { get; init; }
}
