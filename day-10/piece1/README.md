# Day 10 – Task 1: EF Core change tracker and AsNoTracking

A small console app (`TrackingLab`) that shows what the EF Core change tracker does,
when it gets in the way, and how much it costs on a 10,000-row read.

## Setup

- SQL Server 2022 in Docker (the same container as Day 8/9), database `TrackingLab`
- EF Core 10.0.15, code-first: one table `Quotes` (Id, Author, Category, Text, CreatedAt, Likes)
- `sql/01-seed-10k.sql` loads 10,000 rows

```powershell
cd day-10\piece1
dotnet ef database update
# run sql/01-seed-10k.sql against TrackingLab
dotnet run -c Release
```

## What each step shows

| Step | Query | Result |
|---|---|---|
| 2a | `db.Quotes.OrderBy(q => q.Id).Take(5).ToList()` | 5 tracked; state `Unchanged` → `Modified` after `Likes++`; `HasChanges() = True` |
| 2b | same + `.AsNoTracking()` | 0 tracked; state `Detached` before and after; `HasChanges() = False` |
| 3a | `First(q => q.Id == 1)` twice, tracking | same C# object (`True`), 1 tracked (identity resolution) |
| 3b | same, `AsNoTracking` | two different objects (`False`), 0 tracked |
| 3c | load, set `Likes = 99999` in memory, query again | re-query returns `99999`, but the database still has `37` (stale data) |

**The stale-data gotcha (3c):** when a row is already tracked, a new query still goes to the
database, but EF hands back the object it already has. It does not overwrite your in-memory
values with the database values.

## Measurement: 10,000-row read

The two variants:

```csharp
db.Quotes.ToList();                 // Tracking
db.Quotes.AsNoTracking().ToList();  // AsNoTracking
```

How it was measured: a Release build, a fresh `DbContext` for every run, 1 warm-up run (not
counted), then 5 measured runs averaged. `GC.Collect()` runs before each run. Time comes from
`Stopwatch`, and memory from `GC.GetAllocatedBytesForCurrentThread()`.

| Run | Tracking | AsNoTracking |
|---|---|---|
| 1 | 195.1 ms, 12.10 MB | 93.5 ms, 6.52 MB |
| 2 | 149.8 ms, 12.09 MB | 75.4 ms, 6.52 MB |
| 3 | 183.6 ms, 12.28 MB | 84.0 ms, 6.52 MB |
| **Average** | **~176 ms, ~12.2 MB** | **~84 ms, 6.52 MB** |

Both variants send the same SQL and return 10,000 rows. AsNoTracking was about **2× faster**
and allocated about **46% less memory**. The difference is all EF work after the data arrives:
with tracking, EF builds an entry for each row, keeps a snapshot of the original values, and
checks the identity map.

## When to use AsNoTracking

- **Use it** for read-only queries: lists, reports, API GET endpoints, and anything you
  display but don't save.
- **Don't use it** when you load entities to change them and call `SaveChanges()`.
  Untracked entities are `Detached`, so EF never sees your edits and nothing is saved
  (see step 2b: `HasChanges() = False` after the edit).
- If you need no tracking but still want one object per row,
  `AsNoTrackingWithIdentityResolution()` gives you that without the change tracker.
