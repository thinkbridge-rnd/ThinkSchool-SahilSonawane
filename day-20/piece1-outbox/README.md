# Day 20, Task 1: The outbox pattern

`POST /api/quotes` saves the quote and an outbox row in one SQL transaction. A background relay then publishes
the row to Service Bus and marks it as published.

```
POST /api/quotes
  one transaction: insert into Quotes + insert into OutboxMessages  -> return 200

OutboxRelay (every 2 seconds)
  read rows where PublishedAtUtc is NULL -> publish to Service Bus -> set PublishedAtUtc
```

**Why:** in Day 19 the endpoint saved the quote and then published the event. SQL Server and Service Bus cannot
share a transaction, so a crash between the two steps lost the event for good.

The API is a copy of `day-19/piece1-service-bus`. The publisher, both workers and `IdempotentHandler` are unchanged.

| File | Change |
|---|---|
| `BackgroundJobs/Outbox/OutboxMessage.cs` | New: the outbox table |
| `BackgroundJobs/Outbox/OutboxRelay.cs` | New: publishes the waiting rows |
| `Repositories/QuoteRepository.cs` | Saves the quote and the outbox row in one transaction |
| `Extensions/QuoteEndpointExtensions.cs` | No longer publishes |
| `Data/AppDbContext.cs`, `AddOutboxMessages` migration | The table and its relationship |
| `Program.cs` | Registers the relay |

## The outbox table

```csharp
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
```

One quote can have many events (one-to-many). Deleting a quote keeps its events and sets `QuoteId` to `NULL`
(`DeleteBehavior.SetNull`): with `Cascade`, an event that was not published yet would be lost.

## One transaction

From `QuoteRepository.AddAsync`:

```csharp
await using var transaction =
    await dbContext.Database.BeginTransactionAsync(cancellationToken);

// First save: SQL Server creates quote.Id, which the event needs.
dbContext.Quotes.Add(quote);
await dbContext.SaveChangesAsync(cancellationToken);

// Second save: the event, waiting to be published by the relay.
dbContext.OutboxMessages.Add(new OutboxMessage
{
    QuoteId = quote.Id,
    Payload = JsonSerializer.Serialize(
        new QuoteCreatedEvent(quote.Id, quote.OwnerId)),
    CreatedAtUtc = DateTime.UtcNow
});
await dbContext.SaveChangesAsync(cancellationToken);

// Until this line, nothing is permanent. A crash before it undoes both.
await transaction.CommitAsync(cancellationToken);
```

## The relay

`OutboxRelay` is a `BackgroundService` that runs this every 2 seconds. If publishing fails, it logs the error and
tries again in the next round.

```csharp
// The oldest events that are not published yet.
var pending = await db.OutboxMessages
    .Where(m => m.PublishedAtUtc == null)
    .OrderBy(m => m.Id)
    .Take(20)
    .ToListAsync(cancellationToken);

foreach (var row in pending)
{
    var quoteCreated = JsonSerializer.Deserialize<QuoteCreatedEvent>(row.Payload)!;

    CrashIfAsked("BeforePublish");
    // Publish FIRST, mark second. The other way round, a crash in
    // between would lose the event. This way it is only sent twice, and
    // the consumers skip the second one (same MessageId).
    await publisher.PublishAsync(quoteCreated, cancellationToken);

    CrashIfAsked("AfterPublish");

    row.PublishedAtUtc = DateTime.UtcNow;
    await db.SaveChangesAsync(cancellationToken);

    logger.LogInformation("Outbox row {OutboxId} marked as published", row.Id);
}
```

`CrashIfAsked` is only for the tests below. It works only in Development, when `Outbox:CrashAt` is set, and ends the
process with `Environment.FailFast`: a real crash, with no graceful shutdown.

## Crash tests

Log lines are shortened: trace IDs and logger names are removed. Log times are local (UTC+5:30); the table is in UTC.

### Crash before publishing (quote 2003)

```
[11:24:28 INF] Created quote 2003 for user 1
[11:24:29 FTL] Simulated crash: BeforePublish
```

The event was never sent, but its row was waiting:

| Id | QuoteId | PublishedAtUtc |
|---|---|---|
| 2 | 2003 | NULL |

After a normal restart, the relay found the row and published it:

```
[11:28:30 INF] Published quote-created-2003
[11:28:30 INF] Audit: quote 2003 was created by user 1
[11:28:30 INF] Outbox row 2 marked as published
[11:28:32 INF] Email sent for quote 2003 to user 1
```

| Id | QuoteId | PublishedAtUtc |
|---|---|---|
| 2 | 2003 | 2026-12-30 05:58:30 |

### Crash after publishing, before marking the row (quote 2004)

```
[11:31:01 INF] Created quote 2004 for user 1
[11:31:01 INF] Published quote-created-2004
[11:31:01 FTL] Simulated crash: AfterPublish
```

Service Bus had the message, but the row still said it was not published:

| Id | QuoteId | PublishedAtUtc |
|---|---|---|
| 3 | 2004 | NULL |

After a normal restart, the relay published it a second time. Each worker did its work once and skipped the other copy:

```
[11:33:08 INF] Published quote-created-2004
[11:33:08 INF] Audit: quote 2004 was created by user 1
[11:33:09 INF] Outbox row 3 marked as published
[11:33:09 INF] [quote-audit] Duplicate quote-created-2004 skipped
[11:33:11 INF] Email sent for quote 2004 to user 1
[11:33:11 INF] [email-notifications] Duplicate quote-created-2004 skipped
```

## Why nothing is lost or handled twice

| The app crashes... | What happens |
|---|---|
| Before the commit | Neither the quote nor the event is saved. The caller gets an error. (Not tested; this is how SQL transactions work.) |
| After the commit, before publishing | The row is still `NULL`, so the relay publishes it after the restart |
| After publishing, before marking the row | The relay publishes it again with the same `MessageId`, and the consumers skip the copy |

- **Not lost:** a row is marked only after Service Bus has accepted the message. This is at-least-once delivery.
- **Not handled twice:** `MessageId` is built from the quote ID, so every copy has the same one. The primary key of
  `ProcessedMessages` (consumer + `MessageId`) rejects the second copy.

## Known limits

- **Real emails:** if a consumer crashes after sending an email but before its own commit, a real email would be sent
  twice.
- **A row that can never be published** would hold back the rows after it, because the relay works in order.
- **Several copies of the app** can publish the same row at the same time. The consumers skip the copies.
- **Old rows are never deleted.** A real system would clean up published rows.

## Run it

Needs the Day 19 Service Bus namespace, Docker, `az login`, and the `ConnectionStrings:QuotesDb`, `Jwt:SigningKey` and
`SeedUser:Password` user secrets.

```powershell
# From the repository root
docker compose -f day-5\piece6\docker-compose.yml up -d sqlserver
dotnet run --project day-20\piece1-outbox\QuotesApi --launch-profile http
```

For a crash test, add `-- --Outbox:CrashAt=BeforePublish` or `-- --Outbox:CrashAt=AfterPublish` at the end, and add a
quote. Then start the app again without it.
