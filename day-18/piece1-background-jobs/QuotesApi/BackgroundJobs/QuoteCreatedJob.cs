namespace QuotesApi.BackgroundJobs;

// The message placed in the queue. Only simple values: the job runs after the
// request has ended, when the request's DbContext is already disposed.
public record QuoteCreatedJob(int QuoteId, string UserId);
