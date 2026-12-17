# Day 10 -- Task 1: The EF Core change tracker and AsNoTracking

## 1. What was the goal?

The task:

1.  **Show** what the EF Core change tracker does: entity states, identity resolution, and
    detecting changes.
2.  **Show** where it gets in the way (stale data).
3.  **Measure** a 10,000-row read with tracking and with `AsNoTracking`.

To hand in: the two query variants, the time and memory numbers, and one line on when
*not* to use `AsNoTracking`.

**Result:**

| | Tracking | AsNoTracking |
|---|---|---|
| Rows returned | 10,000 | 10,000 |
| SQL sent | the same `SELECT` | the same `SELECT` |
| Average time (3 runs × 5) | **~176 ms** | **~84 ms** (about 2× faster) |
| Memory allocated | **~12.2 MB** | **6.52 MB** (about 46% less) |
| Can `SaveChanges()` see edits? | Yes | **No** |

Code and results: [`day-10/piece1/README.md`](../../piece1/README.md).

## 2. Why this matters, in one line each

-   **Most queries in a web app only read.** Lists, reports and GET endpoints never save,
    so tracking them is wasted work.
-   **Tracking is on by default.** You pay for it unless you turn it off.
-   **Turning it off in the wrong place breaks saving without any error.** You change an
    object, call `SaveChanges()`, and nothing happens.

## 3. Key ideas, simply

### 3.1 What is the change tracker?

When EF loads a row with tracking on, it does three extra things:

1.  **It remembers the object.** It adds the object to a list (the "identity map", keyed by
    the primary key).
2.  **It takes a snapshot.** It keeps a copy of the original values ("Likes was 37").
3.  **It compares later.** On `SaveChanges()`, it compares each object with its snapshot and
    writes an `UPDATE` only for what changed.

**Everyday example:** a teacher photocopies your answer sheet before handing it back. Later
they compare the copy with your sheet to see what you changed. That photocopy is the
snapshot, and it costs paper (memory) and time.

### 3.2 Entity states

| State | Meaning | Where we saw it |
|---|---|---|
| `Unchanged` | Tracked, same as the database | Step 2a, right after loading |
| `Modified` | Tracked, and a value was changed | Step 2a, after `Likes++` |
| `Added` | New. `SaveChanges()` will `INSERT` it | (not in this task) |
| `Deleted` | `SaveChanges()` will `DELETE` it | (not in this task) |
| `Detached` | **Not tracked at all.** EF doesn't know about it | Step 2b, `AsNoTracking` |

-   `db.ChangeTracker.Entries()` lists every tracked object.
-   `db.Entry(obj).State` shows one object's state.
-   `db.ChangeTracker.HasChanges()` asks: is there anything to save?

### 3.3 Identity resolution (Step 3a/3b)

-   **With tracking:** the same row queried twice gives the **same C# object**
    (`ReferenceEquals = True`). EF sees "Id 1 is already tracked" and hands back the one
    it has.
-   **With `AsNoTracking`:** you get **two separate objects** with the same values (`False`).

**Why we used `First()` and not `Find()`:** `Find()` checks the tracker first. The second
`Find(1)` doesn't go to the database at all, so the demo would prove nothing. `First()`
always sends SQL, which shows that EF really does reuse the object.

### 3.4 The stale-data gotcha (Step 3c)

```
Likes loaded from database:      37
Likes after re-query (tracking): 99999   <- our unsaved in-memory value
Likes really in the database:    37
```

-   We changed `Likes` in memory but **did not save**, then queried again.
-   The query **did** go to the database and got 37, but EF **kept the object it already
    had**. It does not overwrite your object with fresh values.
-   **The lesson:** a long-lived `DbContext` can show you old data. Keep a `DbContext` short
    (one per request), or use `AsNoTracking` to read fresh values.

### 3.5 What `AsNoTracking` changes and what it doesn't

| | Changes? |
|---|---|
| The SQL sent to SQL Server | **No.** It's the same query |
| Rows returned | **No** |
| EF work after rows arrive (snapshot, identity map, entries) | **Yes, it's skipped** |
| Memory and time | **Yes, less of both** |
| `SaveChanges()` sees your edits | **Yes, it no longer does** |

So `AsNoTracking` doesn't make the database faster. It makes **EF's own work** smaller.

### 3.6 `AsNoTrackingWithIdentityResolution` (concept only)

It's in between: no change tracking, but the same row still becomes one object. It's useful
when you load related data (for example, many quotes with the same author) and want one
author object instead of duplicates. We didn't measure it.

## 4. How we measured (and why each part)

| What we did | Why |
|---|---|
| Release build (`-c Release`) | A Debug build is slower and would distort the numbers |
| A fresh `DbContext` for every run | Otherwise run 2 finds the rows already tracked |
| 1 warm-up run, not counted | The first run pays one-time costs (model building, connection, JIT) |
| 5 measured runs, averaged | A single run is noisy |
| `GC.Collect()` before each run | Start each run from a clean memory state |
| `Stopwatch` | Time |
| `GC.GetAllocatedBytesForCurrentThread()` | Memory allocated during the query |
| Synchronous `ToList()` | Async can switch threads, which breaks the per-thread memory count |
| Ran the whole program 3 times | To check the results repeat |

**Raw results:**

| Run | Tracking | AsNoTracking |
|---|---|---|
| 1 | 195.1 ms, 12.10 MB | 93.5 ms, 6.52 MB |
| 2 | 149.8 ms, 12.09 MB | 75.4 ms, 6.52 MB |
| 3 | 183.6 ms, 12.28 MB | 84.0 ms, 6.52 MB |

**Reading them:** the memory numbers are very stable (the same work every time). The times
move by ±20–40 ms (the database, Docker and Windows doing other things), but AsNoTracking
wins clearly in every run.

## 5. When to use which

| Situation | Use |
|---|---|
| Show a list, a report, a GET endpoint | `AsNoTracking()` |
| Load, change, then `SaveChanges()` | **Tracking** (the default) |
| Read-only, but with related data you want de-duplicated | `AsNoTrackingWithIdentityResolution()` |
| A whole read-only context | `optionsBuilder.UseQueryTrackingBehavior(QueryTrackingBehavior.NoTracking)` |

**When NOT to use `AsNoTracking`:** when you load entities to change and save them.
They're `Detached`, so `SaveChanges()` sees nothing and nothing is written, **with no
error** (Step 2b: `HasChanges() = False` after the edit).

## 6. Mistakes and gotchas from this task

-   **`CreateDbContext()` without arguments doesn't compile (CS7036).** Our factory's method is
    `CreateDbContext(string[] args)`, so we pass `args`.
-   **A local function must come last.** `void Measure(...)` sits at the end of `Program.cs`,
    and no top-level statements may come after it.
-   **A typo in a file name doesn't break the build.** `TrackingLabDbCotextFactory.cs` still
    compiled, because C# goes by the class name, not the file name. Rename it anyway for
    readability.
-   **Don't benchmark in a web endpoint.** HTTP, JSON and the browser add their own time,
    which hides the EF difference. A console app measures only the query.

## 7. One-line summary

> Tracking costs time and memory for every row loaded, so turn it off (`AsNoTracking`) for
> read-only queries, which here was about 2× faster with 46% less memory. Keep it on whenever
> you plan to change entities and call `SaveChanges()`.
