namespace QuotesApi.BackgroundJobs;

// The message content, sent as JSON: {"QuoteId":51,"UserId":"1"}
public record QuoteCreatedEvent(int QuoteId, string UserId);  // type
