# Day 19, Task 1: Azure Service Bus topic + dead-letter queue

`POST /api/quotes` saves the quote and publishes one message to a Service Bus topic. Two subscriptions
each get a copy, and a worker reads each one.

```
                                    +-> email-notifications -> QuoteEmailWorker (simulated 2 s email)
POST /api/quotes -> save -> topic --+
                       quote-events +-> quote-audit         -> QuoteAuditWorker (audit log line)
```

This replaces the in-memory queue from Day 18, which lost its waiting jobs when the app stopped. The API is a
copy of `day-18/piece1-background-jobs/QuotesApi`. The Day 19 code is in `BackgroundJobs/`:

| File | Purpose |
|---|---|
| `QuoteCreatedEvent.cs` | The message: quote ID and user ID |
| `IQuoteEventPublisher.cs`, `ServiceBusQuoteEventPublisher.cs` | Publish to the topic |
| `QuoteEmailWorker.cs`, `QuoteAuditWorker.cs` | One `BackgroundService` per subscription |
| `IdempotentHandler.cs` | Shared by both workers: skips duplicates, completes or abandons the message |
| `ProcessedMessage.cs` | One row per handled message (table `ProcessedMessages`) |

Azure: namespace `sb-quotes-6999` (Standard), both subscriptions with a max delivery count of 3. The app signs in
with `DefaultAzureCredential` and the role "Azure Service Bus Data Owner", so no connection string is stored.

## Publisher

```csharp
var message = new ServiceBusMessage(BinaryData.FromObjectAsJson(quoteCreated))
{
    // The idempotency key. Built from the quote ID, so publishing the
    // same event again gives the same key. A random ID would not.
    MessageId = $"quote-created-{quoteCreated.QuoteId}",
    ContentType = "application/json"
};

await _sender.SendMessageAsync(message, cancellationToken);
```

## Consumer

From `QuoteEmailWorker` (`QuoteAuditWorker` is the same for `quote-audit`):

```csharp
await using var processor = client.CreateProcessor(
    ServiceBusQuoteEventPublisher.TopicName,
    Subscription,
    new ServiceBusProcessorOptions
    {
        // IdempotentHandler completes or abandons each message itself.
        AutoCompleteMessages = false,
        MaxConcurrentCalls = 1
    });

processor.ProcessMessageAsync += args =>
    handler.HandleAsync(Subscription, args, SendEmailAsync);
```

`IdempotentHandler` then completes the message, or abandons it when something fails:

```csharp
try
{
    var isNew = await ProcessOnceAsync(
        consumerName, message, doWork, args.CancellationToken);

    if (!isNew)
        logger.LogInformation(
            "[{Consumer}] Duplicate {MessageId} skipped",
            consumerName, message.MessageId);

    // Done (now or earlier): remove the message from the subscription.
    await args.CompleteMessageAsync(message);
}
catch (Exception exception)
{
    logger.LogWarning(
        "[{Consumer}] Attempt {DeliveryCount} failed for {MessageId}: {Reason}",
        consumerName, message.DeliveryCount, message.MessageId, exception.Message);

    // Make it available again. After the subscription's max delivery
    // count (3), Service Bus moves it to the dead-letter queue.
    await args.AbandonMessageAsync(message);
}
```

## Idempotency key

Service Bus delivers at least once, so the same message can arrive twice. The key is **`ConsumerName` + `MessageId`**,
because both subscriptions receive the same `MessageId` and each must handle it once. It is the primary key of
`ProcessedMessages`, so the database itself rejects a duplicate.

```csharp
await using var transaction =
    await db.Database.BeginTransactionAsync(cancellationToken);

db.ProcessedMessages.Add(new ProcessedMessage
{
    ConsumerName = consumerName,
    MessageId = message.MessageId,
    ProcessedAtUtc = DateTime.UtcNow
});

try
{
    // Save the ID BEFORE the work. The primary key lets only one
    // consumer in, even if two receive the message at the same moment.
    await db.SaveChangesAsync(cancellationToken);
}
catch (DbUpdateException exception) when (IsDuplicateKey(exception))
{
    return false;
}

// If the work fails, the transaction is rolled back and the ID is
// removed, so the retry is not mistaken for a duplicate.
await doWork(quoteCreated, cancellationToken);

await transaction.CommitAsync(cancellationToken);
return true;
```

## Results

Log lines are shortened: trace IDs and logger names are removed.

**Two subscriptions.** One quote, handled once by each worker:

```
[13:48:51 INF] Published quote-created-1002
[13:48:51 INF] Audit: quote 1002 was created by user 1
[13:48:53 INF] Email sent for quote 1002 to user 1
```

**Competing consumers.** Two copies of the app ran, and 12 quotes were sent to port 5115 only. The copies shared
the messages, and no quote was handled twice:

| App copy | Emails sent for quotes |
|---|---|
| Port 5115 | 1003, 1005, 1007, 1009, 1011, 1013 |
| Port 5116 | 1004, 1006, 1008, 1010, 1012, 1014 |

**Idempotency.** `quote-created-1002` was sent again from the portal. Both workers skipped it:

```
[14:14:22 INF] [email-notifications] Duplicate quote-created-1002 skipped
[14:14:22 INF] [quote-audit] Duplicate quote-created-1002 skipped
```

**Poison message.** The body `this is not json` was sent with the message ID `posion-1` (typed that way in the portal).
It failed 3 times in each subscription. For `email-notifications`:

```
[14:17:05 WRN] [email-notifications] Attempt 1 failed for posion-1: 'this is not json' is an invalid JSON literal. ...
[14:17:05 WRN] [email-notifications] Attempt 2 failed for posion-1: 'this is not json' is an invalid JSON literal. ...
[14:17:05 WRN] [email-notifications] Attempt 3 failed for posion-1: 'this is not json' is an invalid JSON literal. ...
```

Service Bus then moved it to the dead-letter queue with the reason `MaxDeliveryCountExceeded`:

![posion-1 in the email-notifications dead-letter queue](evidence/dead-letter-queue.png)

## Known limits

- **Lost event:** if the app crashes after saving the quote but before publishing, or publishing fails, the event is
  lost. The outbox pattern would fix this.
- **Duplicate email:** if the app crashes after sending an email but before the commit, a real email would be sent twice.
- **Retries are immediate:** all 3 attempts ran within a second, so a short outage could also send a good message to
  the dead-letter queue.
- **Dead-lettered messages stay there** until someone inspects and resends or removes them. Nothing does this
  automatically.

## Run it

Needs Docker, `az login` with the role above, and the `ConnectionStrings:QuotesDb`, `Jwt:SigningKey` and
`SeedUser:Password` user secrets.

```powershell
# From the repository root
docker compose -f day-5\piece6\docker-compose.yml up -d sqlserver
dotnet run --project day-19\piece1-service-bus\QuotesApi --launch-profile http
```

For a second copy, run the same command in another terminal with `--no-build` before `--project` and
`-- --urls http://localhost:5116` at the end.
