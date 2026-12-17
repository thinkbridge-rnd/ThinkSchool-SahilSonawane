# Day 10 – Task 2: Query translation + projections

Know what EF sends to the database: log the generated SQL, replace a whole-entity query with a
DTO projection, and catch one accidental client-side evaluation.

## Setup

- This is a copy of `day-10/piece1`: the same `TrackingLab` database, the same 10,000 seeded `Quotes`, no new migration
- EF Core 10.0.15, SQL Server 2022 in Docker

```powershell
cd day-10\piece2
dotnet run
```

## 1. Logging the generated SQL

In `Data/TrackingLabDbContextFactory.cs`:

```csharp
.UseSqlServer(ConnectionString)
.LogTo(Console.WriteLine,
       new[] { DbLoggerCategory.Database.Command.Name },   // only the SQL commands
       LogLevel.Information)
.EnableSensitiveDataLogging()                               // show parameter values: DEV ONLY
```

- `LogTo` prints each SQL command. The category filter hides EF's other messages.
- `EnableSensitiveDataLogging` shows the real values (`@category='tech'`) instead of `'?'`.
  Keep it in development only, because in production those values can be personal data.

## 2. Whole entity vs DTO projection

The query is "the 10 most-liked quotes in a category" (`category = "tech"`).

**Before: whole entities**

```csharp
var quotes = db.Quotes
    .Where(q => q.Category == category)
    .OrderByDescending(q => q.Likes)
    .Take(10)
    .ToList();
```

```sql
-- Parameters=[@p='10', @category='tech' (Size = 20)]
SELECT TOP(@p) [q].[Id], [q].[Author], [q].[Category], [q].[CreatedAt], [q].[Likes], [q].[Text]
FROM [Quotes] AS [q]
WHERE [q].[Category] = @category
ORDER BY [q].[Likes] DESC
```

**After: projection to `QuoteSummaryDto`**

```csharp
public class QuoteSummaryDto
{
    public int Id { get; set; }
    public string Author { get; set; } = "";
    public int Likes { get; set; }
}

var quotes = db.Quotes
    .Where(q => q.Category == category)
    .OrderByDescending(q => q.Likes)
    .Take(10)
    .Select(q => new QuoteSummaryDto
    {
        Id = q.Id,
        Author = q.Author,
        Likes = q.Likes
    })
    .ToList();
```

```sql
-- Parameters=[@p='10', @category='tech' (Size = 20)]
SELECT TOP(@p) [q].[Id], [q].[Author], [q].[Likes]
FROM [Quotes] AS [q]
WHERE [q].[Category] = @category
ORDER BY [q].[Likes] DESC
```

| | Whole entity | DTO projection |
|---|---|---|
| Columns fetched | 6 (incl. `Text`, ~150 chars/row) | **3** |
| `WHERE` / `ORDER BY` / `TOP` | same | same |
| Result | 10 rows, first: Author 136 (995 likes) | **same** |
| Change-tracked | yes | no (DTOs are not entities) |

EF reads the `Select` expression and puts only the columns used into the SQL. The answer is
identical, with less data read, sent and materialized.

## 3. Accidental client-side evaluation: caught and fixed

**Bad: `AsEnumerable()` before `Where`**

```csharp
var popular = db.Quotes
    .AsEnumerable()                  // everything after this runs in C#
    .Where(q => q.Likes > minLikes)  // minLikes = 990
    .ToList();
```

```sql
-- Parameters=[]
SELECT [q].[Id], [q].[Author], [q].[Category], [q].[CreatedAt], [q].[Likes], [q].[Text]
FROM [Quotes] AS [q]
```

```
Matches: 90, rows loaded into C#: 10000
```

The SQL has **no `WHERE`** and **no parameters**. All 10,000 rows were downloaded and turned into
tracked entities, and C# then threw away 9,910 of them. There was no error and the answer was
correct, so only the SQL log revealed the problem.

**Fixed: `Where` stays on `IQueryable`, so it is translated to SQL**

```csharp
var popular = db.Quotes
    .Where(q => q.Likes > minLikes)
    .ToList();
```

```sql
-- Parameters=[@minLikes='990']
SELECT [q].[Id], [q].[Author], [q].[Category], [q].[CreatedAt], [q].[Likes], [q].[Text]
FROM [Quotes] AS [q]
WHERE [q].[Likes] > @minLikes
```

```
Matches: 90, rows loaded into C#: 90
```

The same 90 matches, with 90 rows loaded instead of 10,000. The filter runs in SQL Server.

("Rows loaded into C#" is `ChangeTracker.Entries().Count()`. Every row EF materialized as an
entity is tracked, so it counts what actually came back from the database.)

## Takeaways

- **Read the SQL log.** The column list shows over-fetching, and a missing `WHERE` shows client-side
  filtering.
- **Project to a DTO** when you need only some columns. You get fewer columns and no tracking.
- **Keep filters before `ToList()` / `AsEnumerable()`.** Anything after them runs in C# on
  rows that were already downloaded.
- EF Core 3+ **throws** when a `Where` uses something it can't translate (for example, a custom C#
  method). An early `AsEnumerable()` / `ToList()` gives **no error**, so it is the one you must catch
  in the log.
