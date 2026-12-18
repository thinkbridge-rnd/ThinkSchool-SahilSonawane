# Day 11 Task 2: Drop p99 by 10× — Learning Notes

## 1. The goal, and what I got

**Task:** fix the slow endpoint from Task 1. Remove the N+1, add the right index, re-measure under the
**same** load, and show the before/after plans. Target: p99 at least 10× lower.

| | Before (Task 1) | After (Task 2, warm) |
|---|---|---|
| **p99** | **78,000 ms** | **1,530 ms** (51× better) |
| p50 | 58,440 ms | 826 ms |
| SQL queries per request | 551 | **1** |
| Logical reads per request | ~1,300,000 | **5,606** |
| Throughput | 0.066 req/s | 4.27 req/s |

My own goal was **p99 under 2,000 ms**: reached. Stretch goals (p50 < 500 ms, p95 < 1 s): not reached, and I said so.

## 2. Why this matters

- A fix without numbers is an opinion. "p99 78 s → 1.5 s, reads 1.3 M → 5.6 K" is proof.
- The fix was small: **one LINQ rewrite + one index**. Most performance wins come from fixing the access pattern, not from bigger servers.
- Measure the same way before and after, or the comparison means nothing.

## 3. Key ideas, explained simply

### 3.1 Fixing N+1 with a projection

- Before, the code said: *"give me rows, I'll do the math in C#"* — inside a loop.
- After, it says: *"give me the finished answer"* — in one query.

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

| LINQ | SQL EF generated |
|---|---|
| `GroupBy(q => q.Author)` | `GROUP BY [Author]` |
| `g.Count()` | `COUNT(*)` |
| `g.OrderByDescending(q => q.Id).Take(3)` | `ROW_NUMBER() OVER (PARTITION BY Author ORDER BY Id DESC)` + `WHERE row <= 3` |
| `Select(g => new AuthorSummary(...))` | only `Author`, count, `Text`, `Id` — no `OwnerId`, no whole entities |

- Bonus: DTOs are **not tracked** (Day 10), so no change-tracker cost.
- The response shape stayed the same, so clients see no difference (Day 1 lesson: don't break the contract).

### 3.2 `Include` + split queries — when you would use them

- `Include(a => a.Quotes)` loads an entity **with its related list**. It needs a navigation (an `Author` entity with `Quotes`).
  We don't have one (`Author` is just a text column), so projection was the right tool.
- **Cartesian explosion:** one JOIN that loads a parent with several child lists repeats the parent row for every child row.
- `AsSplitQuery()` sends **one query per Include** instead (2–3 queries, never N+1). Use it when an Include returns many child rows.
- Rule of thumb: **read-only screens → projection; loading entities to change them → Include (split if large).**

### 3.3 The right index — and why `nvarchar(max)` blocked it

- An index is a **sorted copy** of one column plus a pointer (`Id`) back to the full row. Like the index at the back of a book.
- `nvarchar(max)` **cannot be an index key**, so first: `HasMaxLength(Quote.MaxAuthorLength)` → `nvarchar(100)`.
  Using the same constant keeps the database rule and the validation rule in step.
- Then `HasIndex(q => q.Author)` → `CREATE INDEX [IX_Quotes_Author]`.
- Every non-clustered index **automatically includes the clustered key** (`Id`).
- The migration is safe: if a value were longer than 100, `ALTER COLUMN` would fail, not cut the text.

### 3.4 Seek, Scan, Key Lookup

| Operator | Meaning | Where I saw it |
|---|---|---|
| **Clustered Index Scan** | read the whole table | before: 50.1K rows read to return 100 |
| **Index Seek** | jump straight to the matching rows | after A: 100 rows |
| **Key Lookup** | go back to the table for columns the index doesn't have (`Text`, `OwnerId`) | after A: 100 lookups, most of the 318 reads |
| **Index Scan** (non-clustered) | read the whole *narrow* index | after B: counting per author — cheap, already sorted |

- A **covering index** (`INCLUDE (Text)`) would remove the Key Lookup — at the cost of copying `Text` into the index. Not needed here.

### 3.5 Reading the new plan (right to left)

- Top branch: Index Scan on `IX_Quotes_Author` → Stream Aggregate = the counts.
- Bottom branch: one Clustered Index Scan → **Sort** (Author, Id DESC) → Segment / Sequence Project (`ROW_NUMBER`) → Filter `row <= 3`.
- Hash Match joins them. **Parallelism** boxes = several CPU cores.
- `Scan count 18` = parallel threads, not 18 table scans.
- `CPU 1,153 ms, elapsed 305 ms` = about 4 cores working at once. That's why 4 concurrent users slowed each other down.

### 3.6 Logical reads: the honest number

- Time changes from run to run; **reads don't**.
- Before: 2,371 × 550 ≈ 1.3 million per request. After A: 318 for one author. After B: 5,606 for the whole answer.

### 3.7 Cold start vs warm

- The first k6 run straight after startup: p99 **2,280 ms**. After one warm-up request: p99 **1,530 ms**.
- The first requests pay one-time costs: EF translating the LINQ, JIT compiling, opening connections, SQL compiling the plan.
- Sign: **p95 = p99 = max** → a few slow outliers, not the typical request.
- Always **warm up before measuring**, and report the cold number too. Hiding it would be dishonest.

### 3.8 A fair comparison

Same data (50,050 rows), same k6 script (4 VUs, 20 requests), same logging (`Warning`), same machine.
Only the code and the index changed.

## 4. Steps I followed

1. Copied piece1 → piece2 (the "before" stays untouched).
2. `AppDbContext`: `HasMaxLength(100)` + `HasIndex(Author)`.
3. `dotnet ef migrations add AddQuoteAuthorIndex` — checked `Up()` had only `AlterColumn` + `CreateIndex`. Applied at startup.
4. Rewrote the endpoint as one `GroupBy` projection.
5. One request with Debug SQL log → confirmed **1 query**, saved the SQL.
6. Logging back to `Warning` → k6 cold run, warm-up, k6 warm run.
7. Plans: the old per-author query (now Seek) and the new query, with `STATISTICS IO, TIME`.
8. README with before/after tables and targets.

## 5. Mistakes and gotchas

- **Forgot the `AppDbContext` change** at first: always check the file before creating a migration,
  otherwise the migration is empty.
- **Cold p99 (2.28 s) missed my own target** — not because of the query, but because of startup. Warm-up fixed the measurement, not the code.
- With 20 samples, p95 and p99 are just the 1–2 slowest requests. Say that.
- `Scan count 18` looks scary but is just parallelism.

## 6. What I would do next (not needed for the target)

- The **Sort** for `ROW_NUMBER` is the most expensive step → an index on `(Author, Id DESC) INCLUDE (Text)` would remove it.
- Every response is ~260 KB (550 authors × 3 quotes) → **paging** would cut time and payload.
- Re-check under more load (more VUs, more requests) for a more reliable p99.

## 7. Interview questions to practise

1. How did you remove the N+1, and what SQL did EF generate?
2. When would you use `Include` + `AsSplitQuery()` instead of a projection? What is cartesian explosion?
3. Why did you have to change `nvarchar(max)` to `nvarchar(100)` before adding the index?
4. What is a Key Lookup, and how would a covering index remove it? What does it cost?
5. Why was the first k6 run slower? How do you handle warm-up honestly?
6. Why compare logical reads, not only time?
7. Why is p50 still ~800 ms with 4 users when one request takes ~370 ms?

## 8. One-line summary

**One `GroupBy` projection + one index: 551 queries → 1, 1.3 M reads → 5.6 K, p99 78 s → 1.53 s (51×), measured the same way before and after.**
