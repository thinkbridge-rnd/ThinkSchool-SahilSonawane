# Day 11 Task 1: Profile a slow endpoint

A deliberately slow endpoint, `GET /api/authors/summary`, was added to the Week-1 Quotes API
and profiled locally: latency under load (k6), the SQL it sends, and the execution plan.
Nothing is fixed here; this is the baseline.

## The endpoint

[QuotesApi/Extensions/AuthorEndpointExtensions.cs](QuotesApi/Extensions/AuthorEndpointExtensions.cs)
returns, for every author, the number of quotes and the 3 latest quote texts. It is written badly on purpose:

```csharp
var authors = await db.Quotes.Select(q => q.Author).Distinct().OrderBy(a => a).ToListAsync(ct); // 1 query
foreach (var author in authors)                                                                // 550 times
{
    var quotes = await db.Quotes.Where(q => q.Author == author).ToListAsync(ct);               // 1 query each
    // count and "latest 3" are then done in C#
}
```

## Setup

- SQL Server 2022 in Docker (`docker compose up -d sqlserver`), database `QuotesDb`.
- [sql/01-seed-quotes.sql](sql/01-seed-quotes.sql) adds 50,000 quotes across 500 authors.
  Total: **50,050 quotes, 550 authors** (incl. the 50 demo quotes).
- `Quotes.Author` is `nvarchar(max)` and has **no index**.

## 1. Baseline latency (k6)

[profiling/k6-authors-summary.js](profiling/k6-authors-summary.js): 4 virtual users share 20 requests.
EF SQL logging set to `Warning` for this run, so the logger does not distort the numbers.

| Metric | Value |
|---|---|
| **p50 (median)** | **58.4 s** |
| **p99** | **78 s** (1 m 18 s) |
| min / avg / p95 / max | 48.5 s / 59.7 s / 72 s / 80 s |
| Success | 20/20 returned 200 (0% failed) |
| Throughput | 0.066 req/s (about 4 requests per minute) |

With only 20 samples, p99 is close to the slowest request. A single request on its own took about 40 s
(server log: `responded 200 in 39398.6415 ms`); 4 at once made each one about 50% slower.

## 2. The offending SQL

Captured from the EF Core command log for **one** request ([profiling/api-run-1.log](profiling/api-run-1.log),
all lines share trace id `630c72b1b4196d0ec697d728aad03122`).

**551 queries for one request:** 1 + 550. Total time inside SQL Server: 11.8 s (average 21 ms per query).

Query 1, once:

```sql
SELECT [q0].[Author]
FROM (
    SELECT DISTINCT [q].[Author]
    FROM [Quotes] AS [q]
) AS [q0]
ORDER BY [q0].[Author]
```

Queries 2–551, the same statement 550 times with a different author:

```sql
-- Parameters=[@author='?' (Size = 4000)]
SELECT [q].[Id], [q].[Author], [q].[OwnerId], [q].[Text]
FROM [Quotes] AS [q]
WHERE [q].[Author] = @author
```

## 3. The execution plan

The per-author query run in VS Code mssql with **Actual Plan** and `SET STATISTICS IO ON`
([sql/plan-author-query.sql](sql/plan-author-query.sql)):

![Execution plan](profiling/plan-author-query.png)

```
Clustered Index Scan [Quotes].[PK_Quotes]   Rows read: 50.1K of 50.1K (100%)
  → Filter                                  Rows kept: 100
  → SELECT                                  Elapsed: 0.374 s

Table 'Quotes'. Scan count 1, logical reads 2371
```

- **Clustered Index Scan:** SQL Server reads the **whole table** (all 50,100 rows) to return 100.
- **A separate Filter operator:** because `Author` is `nvarchar(max)`, the `WHERE` cannot be checked while
  scanning; every row is passed up first and filtered afterwards.
- **No "missing index" hint:** an `nvarchar(max)` column cannot be an index key, so SQL Server does not
  even suggest one.
- **2,371 logical reads per query × 550 queries ≈ 1.3 million page reads (about 10 GB from memory) per request.**

## The two biggest problems

1. **N+1 queries.** One HTTP request sends **551** SQL queries, one per author, inside a C# loop.
   Every query is a separate round trip with its own EF overhead (and the change tracker ends up holding
   all 50,000 quotes). The counting and "latest 3" work that SQL could do in one `GROUP BY` is done in C#.
2. **No usable index on `Quotes.Author`.** Each of those 550 queries is a **full table scan**
   (2,371 pages, 50,100 rows read to return 100). The column is `nvarchar(max)`, so it cannot be indexed
   until it gets a length (`Quote.MaxAuthorLength` is 100).

Together: 550 × full scan = about 1.3 million page reads for one request, which is why p50 is about a minute.

Smaller problem: **over-fetching**. Each query loads every column, including `Text` and `OwnerId`,
just to count rows and keep 3 texts.
