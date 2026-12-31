using QuotesApi.Models;

namespace QuotesApi.BackgroundJobs;

// One row = one event that must be published to Service Bus.
public class OutboxMessage
{
    public int Id { get; init; }

    // Foreign key. Null when the quote has been deleted.
    public int? QuoteId { get; init; }

    // Navigation to the quote: C# only, not a column.
    public Quote? Quote { get; init; }

    // The event as JSON, e.g. {"QuoteId":1015,"UserId":"1"}
    public required string Payload { get; init; }

    public DateTime CreatedAtUtc { get; init; }

    // Null = not published yet. The relay fills it in.
    public DateTime? PublishedAtUtc { get; set; }
}