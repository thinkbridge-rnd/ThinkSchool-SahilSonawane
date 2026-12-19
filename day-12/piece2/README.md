# Day 12 Task 2: EF vs Dapper on a hot read path

The collection details read model from Task 1 (`GET /api/collections/{id}/details`, EF Core) is
reimplemented with **Dapper** (`GET /api/collections/{id}/details-dapper`). Both return the same
`CollectionDetailsView` and identical JSON. Then the SQL and the timing are compared.

**Why this query:** it is the CQRS read side (a page people open often), and on the largest collection
(50 quotes) it does a join, a sort and a count. CQRS lets the read side use different tech from the write
side, which stays EF + aggregate.

## The two implementations

### EF Core ([QuotesApi/Features/Collections/GetCollectionDetails.cs](QuotesApi/Features/Collections/GetCollectionDetails.cs))

```csharp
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
```

### Dapper ([QuotesApi/Features/Collections/GetCollectionDetailsDapper.cs](QuotesApi/Features/Collections/GetCollectionDetailsDapper.cs))

```csharp
private const string Sql = """
    SELECT c.Id,
           c.Name,
           (SELECT COUNT(*) FROM CollectionItems ci WHERE ci.CollectionId = c.Id) AS ItemCount
    FROM Collections c
    WHERE c.Id = @id;

    SELECT q.Id AS QuoteId,
           q.Author,
           q.Text,
           ci.AddedAt
    FROM CollectionItems ci
    INNER JOIN Quotes q ON q.Id = ci.QuoteId
    WHERE ci.CollectionId = @id
    ORDER BY ci.AddedAt, ci.QuoteId;
    """;

public async Task<CollectionDetailsView?> Handle(
    GetCollectionDetailsDapperQuery query, CancellationToken cancellationToken)
{
    var connection = db.Database.GetDbConnection();   // EF's connection, same pool

    using var grid = await connection.QueryMultipleAsync(new CommandDefinition(
        Sql, new { id = query.CollectionId }, cancellationToken: cancellationToken));

    var header = await grid.ReadSingleOrDefaultAsync<CollectionHeader>();
    if (header is null)
        return null;

    var quotes = (await grid.ReadAsync<CollectionQuoteView>()).ToList();

    return new CollectionDetailsView(header.Id, header.Name, header.ItemCount, quotes);
}
```

Both are MediatR query handlers; the endpoints only send the query and return 200 or 404.

## The SQL

**EF generated** (one statement, captured from the EF command log):

```sql
SELECT [c2].[Id], [c2].[Name], [c2].[c], [s].[Id], [s].[Author], [s].[Text], [s].[AddedAt], [s].[CollectionId], [s].[QuoteId]
FROM (
    SELECT TOP(2) [c].[Id], [c].[Name], (
        SELECT COUNT(*)
        FROM [CollectionItems] AS [c0]
        WHERE [c].[Id] = [c0].[CollectionId]) AS [c]
    FROM [Collections] AS [c]
    WHERE [c].[Id] = @query_CollectionId
) AS [c2]
LEFT JOIN (
    SELECT [q].[Id], [q].[Author], [q].[Text], [c1].[AddedAt], [c1].[CollectionId], [c1].[QuoteId]
    FROM [CollectionItems] AS [c1]
    INNER JOIN [Quotes] AS [q] ON [c1].[QuoteId] = [q].[Id]
) AS [s] ON [c2].[Id] = [s].[CollectionId]
ORDER BY [c2].[Id], [s].[AddedAt], [s].[QuoteId], [s].[CollectionId]
```

**Dapper** sends the two statements above in one batch (one round trip).

| | EF | Dapper |
|---|---|---|
| Statements / round trips | 1 / 1 | 2 / 1 |
| Rows for 50 items | 50, each repeating the header (`Id`, `Name`, count) | 1 header row + 50 item rows |
| Extra | `TOP(2)` (to check "single"), `CollectionId`, `QuoteId` (to build the nested list) | only what the view needs |
| Where the collection filter sits | outside the join, on the derived table | `WHERE ci.CollectionId = @id` directly |
| Checked | at build time (LINQ) | only at run time (SQL string) |

## Timing

### Under load (k6)

[profiling/k6-details.js](profiling/k6-details.js): 10 virtual users, 30 s, collection 1 (50 quotes),
both endpoints warmed up first, local SQL Server in Docker, EF logging at `Warning`.

| Metric | EF | Dapper | Difference |
|---|---|---|---|
| p50 | 79.7 ms | **64.1 ms** | 20% faster |
| p95 | 165.2 ms | **119.6 ms** | 28% faster |
| p99 | 259.1 ms | **200.3 ms** | 23% faster |
| Throughput | 112.5 req/s | **139.5 req/s** | +24% |
| Errors | 0 / 3,380 | 0 / 4,194 | |

```powershell
k6 run -e ENDPOINT=details        profiling\k6-details.js
k6 run -e ENDPOINT=details-dapper profiling\k6-details.js
```

### Inside the server (API request log, one warm request each)

| | EF `/details` | Dapper `/details-dapper` |
|---|---|---|
| `responded 200 in` | **78.98 ms** | **5.69 ms** (~14× faster) |
| Trace ID | `b1e8e60f37f0e80e4f22a9d725216787` | `9f1f6088b4dab0721487b500ff1d6c72` |

Repeated Dapper calls stayed at 5–15 ms. The EF command log showed **81 ms inside SQL Server** for the EF query.

### Reading the two views

- The **API log** measures only the server (database + mapping + JSON): the purest EF vs Dapper comparison.
- **k6** measures what the client sees under load, including queueing (10 users, k6, API and SQL Server on one
  laptop, console logging). That is why the gap there is smaller.
- Because the EF time is spent **inside SQL Server**, the gap most likely comes from the **shape of EF's SQL**
  (the collection filter applied outside the join), not from EF's own overhead. To be confirmed by comparing
  logical reads and the actual plans of both statements.
- First calls after startup (not used): EF 825 ms, Dapper 277 ms. EF translates the LINQ the first time.

## Rule for a teammate: Dapper vs EF

Use **EF Core by default** — for all writes (aggregates, change tracking, migrations) and for most reads, written as an
`AsNoTracking` projection to a DTO. Drop to **Dapper only for a read path that is both hot and measured to be slow
because of data access**, or when you need SQL that LINQ can't express well (CTEs, window functions, hints).
Before switching, **read the SQL EF generates**: if the problem is its shape, first try to fix it in LINQ, add an index,
or use EF's raw SQL (`SqlQuery<T>`). When you do use Dapper, keep it on the **read side only**, always use parameters,
return the same read model as the EF version, and cover it with a test, because a typo or a renamed column in a SQL
string only fails at run time.

## Not done (on purpose)

- The logical-reads / plan comparison of the two SQL statements (planned next).
- No Dapper on the write side; the old EF endpoint `/details` stays.
