# Day 11 Task 2: Drop p99 by 10×

Fixes the deliberately slow `GET /api/authors/summary` from [Task 1](../piece1/README.md):
the N+1 is replaced by one projected query, and `Quotes.Author` gets an index.
Re-measured under the same load: same data (50,050 quotes, 550 authors), same k6 script
(4 VUs, 20 requests), same logging (`Warning`).

## Result

| Metric | Before (Task 1) | After (warm) | Improvement |
|---|---|---|---|
| **p99** | **78,000 ms** | **1,530 ms** | **51×** |
| p95 | 72,000 ms | 1,510 ms | 48× |
| p50 | 58,440 ms | 826 ms | 71× |
| min | 48,510 ms | 372 ms | |
| Throughput | 0.066 req/s | 4.27 req/s | 65× |
| Errors | 0 / 20 | 0 / 20 | |
| SQL queries per request | 551 | **1** | |
| Logical reads per request | ~1,300,000 (2,371 × 550) | **5,606** | ~230× |

| Target | Result | |
|---|---|---|
| Task: p99 at least 10× lower (< 7,800 ms) | 1,530 ms (51×) | ✅ |
| Own goal: p99 < 2,000 ms | 1,530 ms | ✅ |
| Stretch: p95 < 1,000 ms | 1,510 ms | ❌ |
| Stretch: p50 < 500 ms | 826 ms | ❌ |

**Cold vs warm.** The first k6 run straight after startup gave p50 695 ms, **p99 2,280 ms**: the first
4 requests paid one-time costs (EF query translation, JIT, opening 4 connections, SQL plan compile).
After one warm-up request the run above gave p99 1,530 ms. With 20 samples, p99 ≈ the slowest request.

## The changes

### 1. Index on `Quotes.Author` ([QuotesApi/Data/AppDbContext.cs](QuotesApi/Data/AppDbContext.cs))

```csharp
modelBuilder.Entity<Quote>(quote =>
{
    // nvarchar(max) cannot be an index key, so give Author a length.
    quote.Property(q => q.Author)
        .IsRequired()
        .HasMaxLength(Quote.MaxAuthorLength);   // 100

    quote.HasIndex(q => q.Author);
});
```

Migration `20261218090208_AddQuoteAuthorIndex`: `Author` `nvarchar(max)` → `nvarchar(100)`, then
`CREATE INDEX [IX_Quotes_Author] ON [Quotes] ([Author])`.

### 2. One projected query instead of N+1 ([QuotesApi/Extensions/AuthorEndpointExtensions.cs](QuotesApi/Extensions/AuthorEndpointExtensions.cs))

Before (551 queries, whole tracked entities, counting in C#):

```csharp
var authors = await db.Quotes.Select(q => q.Author).Distinct().OrderBy(a => a).ToListAsync(ct);
foreach (var author in authors)
{
    var quotes = await db.Quotes.Where(q => q.Author == author).ToListAsync(ct);
    summary.Add(new AuthorSummary(author, quotes.Count,
        quotes.OrderByDescending(q => q.Id).Take(3).Select(q => q.Text).ToList()));
}
```

After (1 query, the database groups, counts and picks the latest 3):

```csharp
var summary = await db.Quotes
    .GroupBy(q => q.Author)
    .OrderBy(g => g.Key)
    .Select(g => new AuthorSummary(
        g.Key,
        g.Count(),
        g.OrderByDescending(q => q.Id).Take(3).Select(q => q.Text).ToList()))
    .ToListAsync(ct);
```

The response shape (`AuthorSummary`) is unchanged, so clients see no difference.
`Include` + `AsSplitQuery()` was not used: there is no `Author` entity with a `Quotes` navigation,
and projection returns only the needed columns.

### The SQL EF now sends (one statement, [profiling/api-run-2.log](profiling/api-run-2.log))

```sql
SELECT [q1].[Author], [q1].[c], [q3].[Text], [q3].[Id]
FROM (
    SELECT [q].[Author], COUNT(*) AS [c]
    FROM [Quotes] AS [q]
    GROUP BY [q].[Author]
) AS [q1]
LEFT JOIN (
    SELECT [q2].[Text], [q2].[Id], [q2].[Author]
    FROM (
        SELECT [q0].[Text], [q0].[Id], [q0].[Author],
               ROW_NUMBER() OVER(PARTITION BY [q0].[Author] ORDER BY [q0].[Id] DESC) AS [row]
        FROM [Quotes] AS [q0]
    ) AS [q2]
    WHERE [q2].[row] <= 3
) AS [q3] ON [q1].[Author] = [q3].[Author]
ORDER BY [q1].[Author], [q3].[Author], [q3].[Id] DESC
```

## Before / after execution plans

Queries: [sql/plan-author-query.sql](sql/plan-author-query.sql) (before) and [sql/plan-after.sql](sql/plan-after.sql) (after),
run with Actual Plan and `SET STATISTICS IO, TIME ON`.

### Before: the per-author query (ran 550 times per request)

![Before plan](profiling/plan-author-query.png)

- **Clustered Index Scan** on `PK_Quotes`: 50.1K of 50.1K rows read, then a separate **Filter** keeps 100.
- **2,371 logical reads**, 0.374 s. No missing-index hint (an `nvarchar(max)` column cannot be indexed).

### After A: the same per-author query, with the index (effect of the index alone)

![After plan A](profiling/plan-after-A-author.png)

- **Index Seek** on `IX_Quotes_Author` finds exactly the 100 rows, then **Key Lookup** on `PK_Quotes`
  fetches `Text` and `OwnerId` for each.
- **318 logical reads** (was 2,371), **7 ms** (was 374 ms).

### After B: the new single query the endpoint sends

![After plan B](profiling/plan-after-B-summary.png)

- Top branch: **Index Scan on `IX_Quotes_Author`** (narrow, already sorted by author) → Stream Aggregate = `COUNT(*)` per author.
- Bottom branch: one **Clustered Index Scan** → **Sort** (Author, Id DESC) → Segment / Sequence Project
  (`ROW_NUMBER`) → Filter `row <= 3` keeps 1,550 of 50.1K rows.
- Hash Match joins the two; the plan runs in **parallel**.
- **5,606 logical reads** (scan count 18 because of parallelism), **305 ms elapsed, 1,153 ms CPU**,
  1,550 rows. This replaces 550 full scans (~1.3 million reads).

## What is left (not needed for the target)

- The **Sort** for `ROW_NUMBER` is the most expensive operator, and the query is CPU-bound
  (1,153 ms CPU for 305 ms elapsed), which is why 4 concurrent requests push p50 to ~800 ms.
  An index on `(Author, Id DESC) INCLUDE (Text)` would remove that sort, at the cost of copying `Text` into the index.
- Every response is ~260 KB (550 authors × 3 quotes). Paging (`?page=&size=`) would cut both time and payload.
