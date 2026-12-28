namespace QuotesApi.BackgroundJobs;

// Takes jobs from the queue and runs them one at a time, outside any request.
public class QuoteJobWorker(
    IQuoteJobQueue queue,
    ILogger<QuoteJobWorker> logger) : BackgroundService
{
    // stoppingToken is cancelled by the host when the app starts to shut down.
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        logger.LogInformation("Quote job worker started");

        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                // Waits here while the queue is empty; shutdown ends the wait.
                var job = await queue.DequeueAsync(stoppingToken);

                await ProcessAsync(job, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Normal shutdown, not an error.
        }

        logger.LogInformation(
            "Quote job worker stopped. Jobs still in the queue (lost): {Count}",
            queue.Count);
    }

    private async Task ProcessAsync(
        QuoteCreatedJob job, CancellationToken stoppingToken)
    {
        try
        {
            logger.LogInformation(
                "Sending email for quote {QuoteId} to user {UserId}",
                job.QuoteId, job.UserId);

            // Simulates a slow email service. No real email is sent.
            await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);

            logger.LogInformation("Email sent for quote {QuoteId}", job.QuoteId);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            logger.LogWarning(
                "Email for quote {QuoteId} cancelled: the app is shutting down",
                job.QuoteId);

            // Let ExecuteAsync end its loop.
            throw;
        }
        catch (Exception exception)
        {
            // One failed job must not stop the worker: an exception that leaves
            // ExecuteAsync stops the whole app by default.
            logger.LogError(
                exception, "Email for quote {QuoteId} failed", job.QuoteId);
        }
    }
}
