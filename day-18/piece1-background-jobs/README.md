# Day 18: Background jobs

`POST /api/quotes` saves the quote, puts a small job in a queue and returns. A `BackgroundService`
takes the job from the queue and does the slow work (a simulated 5-second email) outside the request.

```
POST /api/quotes -> save quote -> queue a QuoteCreatedJob -> return 200
                                          |
                                          v
                              QuoteJobWorker -> "send email" (5 s)
```

Saving the quote stays in the request: it is fast, and the caller needs the ID or the error.

The API is a copy of `day-5/piece6/QuotesApi`. The Day 18 code is:

| File | Purpose |
|---|---|
| `BackgroundJobs/QuoteCreatedJob.cs` | The message: quote ID and user ID |
| `BackgroundJobs/IQuoteJobQueue.cs` | What the queue can do |
| `BackgroundJobs/QuoteJobQueue.cs` | In-memory queue: a `Channel<T>` holding at most 100 jobs |
| `BackgroundJobs/QuoteJobWorker.cs` | The `BackgroundService` that drains the queue |
| `Program.cs` | Registers the queue (singleton) and the worker (`AddHostedService`) |
| `Extensions/QuoteEndpointExtensions.cs` | Queues the job after the quote is saved |

## The BackgroundService

```csharp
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
```

## How it shuts down cleanly

1. Ctrl+C (or SIGTERM in a container) tells the host to stop.
2. The host cancels `stoppingToken`.
3. If the worker is waiting for a job, the wait ends. If it is running a job, that job is cancelled
   and logged.
4. The loop ends, the worker logs how many jobs were left, and `ExecuteAsync` returns.
5. The host waits for this, up to `HostOptions.ShutdownTimeout` (30 seconds by default).

A clean shutdown does not mean every job is finished. The cancelled job and the jobs still in the
queue are lost, because the queue is only in memory. The quotes are already saved in the database.

## Results

**The request does not wait for the slow work.** The client measured 135 ms; the email finished
about 5 seconds later.

```
[14:11:50 INF] HTTP POST /api/quotes responded 200 in 126.6979 ms
[14:11:55 INF] Email sent for quote 51
```

**Clean shutdown.** 10 quotes were added (62 to 71), then Ctrl+C was pressed. Quote 64 was being
processed and was cancelled; 65 to 71 are the 7 lost jobs.

```
[14:18:38 INF] Application is shutting down...
[14:18:38 WRN] Email for quote 64 cancelled: the app is shutting down
[14:18:38 INF] Quote job worker stopped. Jobs still in the queue (lost): 7
```

(Trace IDs and logger names are removed from the log lines.)

## IHostedService, BackgroundService and Hangfire

| | `IHostedService` | `BackgroundService` | Hangfire |
|---|---|---|---|
| What it is | Interface: `StartAsync`, `StopAsync` | Base class that implements `IHostedService` | Job library |
| Best for | Short work at startup or shutdown | A loop that runs as long as the app, such as draining a queue | Scheduled jobs and jobs that must not be lost |
| You write | Start, stop and task tracking | Only `ExecuteAsync` | Only the job method |
| Jobs survive a restart | No | No, with an in-memory queue | Yes, with persistent storage such as SQL Server |
| Cron schedules, retries, dashboard | Build it yourself | Build it yourself | Built in |
| Extra cost | None | None | A package and usually a database |

**When Hangfire over a hosted service?** When jobs must survive restarts or need cron schedules,
automatic retries or a dashboard; a hosted service is enough for simple in-process work you can afford to lose.

Hangfire can run a job more than once after a crash, so its jobs must be safe to repeat.

## Run it

Needs Docker and the `ConnectionStrings:QuotesDb`, `Jwt:SigningKey` and `SeedUser:Password` user secrets.

```powershell
# From the repository root
docker compose -f day-5\piece6\docker-compose.yml up -d sqlserver
dotnet run --project day-18\piece1-background-jobs\QuotesApi --launch-profile http
```

Log in with `POST /api/auth/login`, send `POST /api/quotes` with the `access_token`, and watch the
console. Press Ctrl+C while jobs are waiting to see the shutdown.
