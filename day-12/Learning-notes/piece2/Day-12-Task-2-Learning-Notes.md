# Day 12 Task 2: EF vs Dapper on a hot read path — Learning Notes

## 1. The goal, and what I got

**Task:** take the read query that most needs to be fast, write it again with **Dapper**, compare the SQL and the
timing with the EF version, and write a rule for a teammate on when to drop to Dapper.

**Query:** collection details — the CQRS read model from Task 1 (`GET /api/collections/{id}/details`),
on collection 1 with 50 quotes (the maximum).

| | EF | Dapper |
|---|---|---|
| Endpoint | `/details` | `/details-dapper` |
| JSON | identical | identical |
| k6 p50 / p95 / p99 (10 users, 30 s) | 79.7 / 165.2 / 259.1 ms | **64.1 / 119.6 / 200.3 ms** |
| Throughput | 112.5 req/s | **139.5 req/s** (+24%) |
| Server time, one warm request (API log) | 78.98 ms | **5.69 ms** |

## 2. Why this matters

- People say both "EF is too slow, use Dapper everywhere" and "never write SQL by hand". Both are wrong.
- The right answer comes from **measuring**, not opinion — same discipline as Day 11.
- In CQRS, the **read side can use different tech** from the write side. That's exactly where Dapper fits.

## 3. Key ideas, explained simply

### 3.1 ORM vs micro-ORM

| | EF Core (ORM) | Dapper (micro-ORM) |
|---|---|---|
| You write | LINQ (C#) | **SQL** (a string) |
| Who builds the SQL | EF (translated once, then cached) | you |
| Mapping rows → objects | EF | Dapper, **by column name** |
| Tracking, saving, migrations | yes | **no** |
| A typo / renamed column | **build** error | **run-time** error (500) |

Everyday example: EF is an automatic car, Dapper is a manual one. The manual can be a bit faster in expert hands,
but you have to do more yourself, and mistakes show up while driving, not in the garage.

### 3.2 The Dapper code, in 4 parts

```csharp
var connection = db.Database.GetDbConnection();          // borrow EF's connection (same pool)
using var grid = await connection.QueryMultipleAsync(     // 2 SELECTs, ONE round trip
    new CommandDefinition(Sql, new { id }, cancellationToken: ct));
var header = await grid.ReadSingleOrDefaultAsync<CollectionHeader>(); // result set 1
var quotes = (await grid.ReadAsync<CollectionQuoteView>()).ToList();  // result set 2
```

- `"""..."""` raw string: multi-line SQL without escaping.
- `@id` + `new { id }` = a **parameter**: the value is sent separately from the SQL text → **no SQL injection**.
  Never build SQL with `"... = " + id`.
- `q.Id AS QuoteId`: rename columns so they match the C# property names.
- Dapper's methods are **extension methods on the connection** (same idea as `MapXxxEndpoints`).

### 3.3 Comparing the SQL

| | EF | Dapper |
|---|---|---|
| Statements / round trips | 1 / 1 | 2 / 1 |
| Rows for 50 items | 50, each repeating the header (Id, Name, count) | 1 header row + 50 item rows |
| Extra | `TOP(2)` (to check "single"), `CollectionId`, `QuoteId` (to build the nested list) | only what the view needs |
| Where the filter sits | outside the join (`LEFT JOIN (items ⋈ quotes) ... ON CollectionId`) | `WHERE ci.CollectionId = @id` directly |

**Lesson:** always **read the SQL EF generates**. Correct LINQ can still produce SQL with a worse shape.

### 3.4 Two ways to measure — and why they differ

| View | Measures | EF vs Dapper |
|---|---|---|
| **API log** (`responded 200 in ... ms`) | only the time **inside the server** | 79 ms vs 5.7 ms (~14×) |
| **k6** (`http_req_duration`) | what the **client** sees under load: queueing + network + server | 80 ms vs 64 ms (~20%) |

- Under load with 10 users on one laptop, much of the client time is **waiting**: k6, API and SQL Server share the CPU,
  and every request writes log lines to the slow console.
- So the **server log** is the purest library comparison; **k6** shows what users would feel.

### 3.5 Where the gap actually came from

- In the EF log, SQL Server itself took **81 ms** — almost all of EF's 79 ms request.
- So the gap is **inside the database**, most likely the **shape of EF's SQL**, not EF's own overhead.
- To confirm later: run both statements with `SET STATISTICS IO, TIME ON` and the actual plan;
  compare logical reads on `Quotes` (scan vs seek).
- If confirmed, the first fix would be to **change the LINQ** (for example start from `CollectionItems` with a `Where`),
  not necessarily to switch to Dapper.

### 3.6 Cold start again

- First calls after startup: EF 825 ms, Dapper 277 ms. EF had to translate the LINQ the first time.
- Never compare first calls. Warm up, then measure (Day 11 lesson).

### 3.7 The middle options before Dapper

- `AsNoTracking` + projection (already done)
- an index
- `EF.CompileAsyncQuery(...)` — skips even the query-cache lookup
- EF raw SQL: `db.Database.SqlQuery<T>(...)` — your own SQL, still inside EF

## 4. My rule for a teammate

Use **EF Core by default** — for all writes (aggregates, change tracking, migrations) and for most reads, written as an
`AsNoTracking` projection to a DTO. Drop to **Dapper only for a read path that is both hot and measured to be slow
because of data access**, or when you need SQL that LINQ can't express well (CTEs, window functions, hints).
Before switching, **read the SQL EF generates**: if the problem is its shape, first try to fix it in LINQ, add an index,
or use EF's raw SQL. When you do use Dapper, keep it on the **read side only**, always use parameters, return the
same read model as the EF version, and cover it with a test, because a typo or a renamed column in a SQL string
only fails at run time.

## 5. Steps I followed

1. Copied `day-12/piece1` → `piece2`, added the `Dapper` package.
2. Wrote `GetCollectionDetailsDapper.cs` (query + handler, hand-written SQL, same read model).
3. Added `GET /api/collections/{id}/details-dapper`.
4. Postman: both endpoints return identical JSON; 404 for an unknown id.
5. Captured EF's SQL once with the Debug log.
6. k6 (10 users, 30 s) against each endpoint after a warm-up.
7. Read the server-side times in the API log.

## 6. Mistakes and gotchas

- **Comparing first calls** (825 vs 277 ms) would have been unfair — cold start.
- **Client time ≠ server time:** k6's 64 ms vs the server's 6 ms for the same Dapper call.
- One run each, on a laptop: small differences can be noise. Order (EF first) could slightly favour Dapper.
- Dapper SQL is a string: a renamed column breaks at run time — needs a test.

## 7. Interview questions to practise

1. What is the difference between an ORM and a micro-ORM?
2. How does Dapper prevent SQL injection?
3. Why did EF's SQL look different from yours? What do `TOP(2)` and the extra columns do?
4. Why is the server-side time so different from the k6 time?
5. Was the gap caused by EF's overhead or by the SQL shape? How would you prove it?
6. What would you try before switching a query to Dapper?
7. Why keep Dapper on the read side only?
8. What does `QueryMultipleAsync` give you?

## 8. One-line summary

**Dapper was faster here (server 79 → 6 ms, k6 p50 80 → 64 ms), but the gap came mostly from the SQL's shape —
so read the SQL first, and use Dapper only for hot, measured read paths.**
