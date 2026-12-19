# Day 12 Task 1: Read models + CQRS-lite

One feature, **collections**, is split into a **command** path (write model) and a **query** path
(read model), using **MediatR 12.5.0** (the last Apache-2.0 version; 13+ needs a licence key).
Same database, same DbContext: no event sourcing, no separate read store.

## Why collections

Reads and writes have different shapes here:

| | Write model | Read model |
|---|---|---|
| Shape | Normalized: `Collections` + `CollectionItems` (only `QuoteId`, `AddedAt`) + `Quotes` | Denormalized: each item already has the quote's `Author` and `Text` |
| Cares about | Rules: valid id, max 50 items, no duplicates, the quote must exist | Exactly what the collection page shows |
| Loads | The `Collection` aggregate, tracked, so it can be saved | One projection, untracked |

## Setup

```csharp
// Program.cs
builder.Services.AddMediatR(cfg =>
    cfg.RegisterServicesFromAssembly(typeof(Program).Assembly));
```

## Command (write side)

[QuotesApi/Features/Collections/AddQuoteToCollection.cs](QuotesApi/Features/Collections/AddQuoteToCollection.cs)

```csharp
public sealed record AddQuoteToCollectionCommand(int CollectionId, int QuoteId)
    : IRequest<AddQuoteToCollectionResult>;

public sealed class AddQuoteToCollectionHandler(
    ICollectionRepository collections,
    IQuoteRepository quotes)
    : IRequestHandler<AddQuoteToCollectionCommand, AddQuoteToCollectionResult>
{
    public async Task<AddQuoteToCollectionResult> Handle(
        AddQuoteToCollectionCommand command, CancellationToken cancellationToken)
    {
        var collection = await collections.GetByIdAsync(command.CollectionId, cancellationToken);
        if (collection is null)
            return new(AddQuoteToCollectionStatus.CollectionNotFound);

        var quote = await quotes.GetByIdAsync(command.QuoteId, cancellationToken);
        if (quote is null)
            return new(AddQuoteToCollectionStatus.QuoteNotFound);

        try
        {
            collection.AddItem(command.QuoteId);   // the rules live in the aggregate
        }
        catch (ArgumentException exception)
        {
            return new(AddQuoteToCollectionStatus.InvalidQuoteId, Error: exception.Message);
        }
        catch (InvalidOperationException exception)
        {
            return new(AddQuoteToCollectionStatus.RuleViolated, Error: exception.Message);
        }

        await collections.UpdateAsync(collection, cancellationToken);
        return new(AddQuoteToCollectionStatus.Added, collection);
    }
}
```

The endpoint `POST /api/collections/{id}/items` now only sends the command and maps the status to HTTP.
**Route, status codes and bodies are unchanged** (200, 404 "Collection not found." / "Quote not found.",
400 ProblemDetails), and the existing integration tests still pass.

## Query and read model (read side)

[QuotesApi/Features/Collections/GetCollectionDetails.cs](QuotesApi/Features/Collections/GetCollectionDetails.cs),
new endpoint `GET /api/collections/{id}/details`

```csharp
public sealed record GetCollectionDetailsQuery(int CollectionId) : IRequest<CollectionDetailsView?>;

public sealed record CollectionDetailsView(int Id, string Name, int ItemCount, List<CollectionQuoteView> Quotes);
public sealed record CollectionQuoteView(int QuoteId, string Author, string Text, DateTime AddedAt);

public sealed class GetCollectionDetailsHandler(AppDbContext db)
    : IRequestHandler<GetCollectionDetailsQuery, CollectionDetailsView?>
{
    public Task<CollectionDetailsView?> Handle(GetCollectionDetailsQuery query, CancellationToken cancellationToken)
    {
        return db.Collections
            .AsNoTracking()
            .Where(c => c.Id == query.CollectionId)
            .Select(c => new CollectionDetailsView(
                c.Id,
                c.Name,
                c.Items.Count(),
                c.Items
                    .Join(db.Quotes, item => item.QuoteId, quote => quote.Id,
                        (item, quote) => new { item, quote })
                    .OrderBy(x => x.item.AddedAt)
                    .ThenBy(x => x.item.QuoteId)
                    .Select(x => new CollectionQuoteView(
                        x.quote.Id, x.quote.Author, x.quote.Text, x.item.AddedAt))
                    .ToList()))
            .SingleOrDefaultAsync(cancellationToken);
    }
}
```

The read side uses the DbContext directly: repositories exist to load and save the aggregate.

## What got simpler

| | Before (`GET /{id}/quotes`, one model for both) | After (`GET /{id}/details`, read model) |
|---|---|---|
| Loads the write aggregate | Yes | No |
| Join and sort | Second query + dictionary + sort in C# | In SQL, one projection |
| Returns | Full `Quote` entities (incl. `OwnerId`) | Exactly what the page shows, plus name and count |
| Endpoint | ~30 lines of logic | Send the query, return 200 or 404 |

And the add-item endpoint went from "two repositories, the aggregate, try/catch and save inside an HTTP lambda"
to "send a command, map the result".

## Verification

- `dotnet test Quotes.slnx`: all existing tests green (the add-item contract is unchanged).
- Manual run in Postman against the local API: details of an existing collection (200), create a collection (201),
  add a quote (200), details show it with author and text (200), duplicate (400), unknown quote (404),
  unknown collection details (404).

## Not done (on purpose)

- Collections still have no login or ownership check (known gap since Day 5). The place to add it is the
  command handler: compare the token's user with `collection.OwnerId`.
- The old `GET /{id}/quotes` is kept so existing clients do not break.
