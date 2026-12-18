# Day 11 Task 1: Profile a slow endpoint — Learning Notes

## 1. The goal, and what I got

**Task:** add a deliberately slow endpoint to the Week-1 API, then measure it like a performance
engineer: latency under load (p50/p99), the SQL it sends, and the execution plan. Name the two biggest problems.

**Endpoint:** `GET /api/authors/summary`. For each author: number of quotes and the 3 latest quotes.
Data: 50,050 quotes, 550 authors.

| What I measured | Result |
|---|---|
| One request alone | ~40 s |
| k6, 4 users, 20 requests: **p50** | **58.4 s** |
| k6: **p99** | **78 s** |
| Errors | 0 of 20 |
| SQL queries for one request | **551** (1 + 550) |
| Plan for one per-author query | Clustered Index Scan, 50.1K rows read to return 100, 2,371 logical reads |

**The two biggest problems:** N+1 queries, and no usable index on `Quotes.Author`.

## 2. Why this matters

- "The API is slow" is one of the most common tickets in a real job. You need a method, not a guess.
- The method is: **measure → find the cause → prove it → fix → measure again.** Today was the first three.
- A query that is fast once (16 ms) can still kill an endpoint if it runs 550 times.

## 3. Key ideas, explained simply

### 3.1 N+1 queries

- **1** query gets a list (550 authors), then **1 more query per item** (550 queries). Total 551.
- Sign in code: a database call **inside a `foreach`**.
- Sign in the log: the **same SQL text repeated** many times with a different parameter, all with the same trace id.
- Everyday example: buying 550 things by going to the shop 550 times, one item per trip.
- Each trip has a fixed cost (network round trip, EF building the command, reading results), even if the query itself is fast.

```csharp
foreach (var author in authors)
{
    var quotes = await db.Quotes.Where(q => q.Author == author).ToListAsync(ct); // runs 550 times
}
```

### 3.2 Missing index → table scan

- `WHERE Author = 'Author 001'` on a column with **no index**: SQL Server has to read **every row** to find the 100 that match.
- In the plan this is a **Clustered Index Scan** ("read the whole table"), not an **Index Seek** ("jump to the rows").
- Everyday example: finding one name in a phone book that is **not sorted** by name: you read every page.
- N+1 and the scan **multiply**: 550 queries × 2,371 pages each ≈ **1.3 million page reads** for one request.

### 3.3 Why `nvarchar(max)` made it worse

- The model never gave `Author` a max length, so EF created it as **`nvarchar(max)`**.
- An `nvarchar(max)` column **cannot be an index key**. So the fix needs two changes: give it a length (`HasMaxLength(100)`), then add the index.
- Two visible effects in the plan:
  - a **separate Filter** box: the `WHERE` could not be checked during the scan, so all 50.1K rows were passed up first;
  - **no "Missing Index" hint**: SQL Server does not suggest an index it cannot build.
- The log showed it too: `@author='?' (Size = 4000)`.

### 3.4 p50 and p99 (percentiles)

- Sort all request times from fastest to slowest.
  - **p50 (median):** half the requests were faster. What a **typical** user feels.
  - **p99:** 99% were faster. What the **unluckiest 1%** feel.
- Why not the average: 99 requests at 100 ms + 1 at 10 s gives an average of ~200 ms, which looks fine, but one user waited 10 s.
- Teams set targets like "p99 under 500 ms".
- With only 20 samples, p99 is basically the slowest request. Say that honestly.

### 3.5 Load testing with k6

- k6 runs a small JavaScript file that sends requests with several **virtual users (VUs)** at once.
- My script: `shared-iterations`, 4 VUs, 20 iterations, `timeout: '300s'`, and `summaryTrendStats` to print `med` (p50) and `p(99)`.
- **Under load, it got slower:** ~40 s alone → ~58 s with 4 at once. The requests compete for the same database and process. A single request would never show this.
- `checks` matter: a fast `500 error` must not look like good performance. All 20 returned 200.

### 3.6 Reading the EF SQL log

- `Executed DbCommand (16ms)` = time inside SQL Server for that query.
- Adding them up: 551 queries = **11.8 s in SQL**, but the request took **39.4 s**. The rest is outside SQL:
  round trips, materializing and **tracking** 50,000 entities (Day 10), and logging.
- The **trace id** on every line ties all 551 queries to one HTTP request.

### 3.7 Reading the execution plan (right to left)

| Box | My numbers | Meaning |
|---|---|---|
| Clustered Index Scan | 50.1K of 50.1K rows | read the whole table |
| Filter | 100 kept | throw away 50,000 rows afterwards |
| SELECT | 0.374 s | the result |
| `STATISTICS IO` | logical reads 2371 | pages read from memory (8 KB each) |

**Logical reads** are the best number to compare before and after a fix. Time changes from run to run; reads don't.

## 4. How I measured (and why each choice)

| Choice | Why |
|---|---|
| Seed 50,000 rows with one set-based `INSERT` | Enough data for the problem to be visible; one statement, not a loop |
| `i % 500` for the author | Each author's rows spread across the whole table, like real data |
| Captured SQL with EF logging at `Debug` | To see every statement |
| Set it back to `Warning` for k6 | Otherwise the load test measures the **logger**, not the endpoint |
| Counted only Serilog lines | Each log message is printed twice (two outputs), the query runs once |
| Plan with a real value (`N'Author 001'`) | The same SQL as the log, runnable in VS Code mssql |

## 5. Mistakes and gotchas from this task

- **Typo:** `MapAuthorEnpoints` → CS1061. The name in `Program.cs` must match the method exactly.
- **Port already in use:** an old `dotnet run` was still running on 5115. The new API crashed at startup,
  and curl hit the old one, so the log counted 0 queries. Always stop the old API (`Ctrl+C`) first.
- **`dotnet run | Out-File` looks stuck:** it is a server, it never finishes; the output goes into the file.
- **1102 queries?** No: each log line is printed twice. The real count is 551.
- **`k6` not recognized:** installed, but the terminal had the old PATH. Reopen VS Code or use
  `& "C:\Program Files\k6\k6.exe"`.
- **Forgot to save the Debug → Warning change** the first time: k6 was measuring the logger.

## 6. What the fix will look like (next task)

1. **One query instead of 551:** `GroupBy(q => q.Author)` + `Select` into the DTO, so SQL does the counting.
2. **Give `Author` a length and an index:** `HasMaxLength(100)` + `HasIndex(q => q.Author)`, then a migration.
3. Project only the needed columns (Day 10 Task 2), no tracking.
4. **Measure again** with the same k6 script and the same plan query, and compare p50/p99 and logical reads.

## 7. Interview questions to practise

1. What is N+1, how do you spot it in code, in the SQL log, and in a trace?
2. Scan vs seek: what does each mean, and which one did you see?
3. Why report p50 and p99 instead of the average?
4. Why did requests get slower under load than alone?
5. Why couldn't SQL Server use or suggest an index on `Author`?
6. Why turn off debug SQL logging before a load test?
7. Why compare logical reads rather than elapsed time?

## 8. One-line summary

**One request = 551 queries, each scanning the whole 50,000-row table: p50 about 1 minute. Measure first, then fix the N+1 and the missing index.**
