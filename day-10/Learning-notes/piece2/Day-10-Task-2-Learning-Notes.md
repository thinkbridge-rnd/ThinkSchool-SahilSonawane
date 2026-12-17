# Day 10 -- Task 2: Query translation + projections

## 1. What was the goal?

Know what EF sends to the database. The task:

1.  **Log** the generated SQL (`LogTo` + `EnableSensitiveDataLogging`, dev only).
2.  **Rewrite** a whole-entity query as `.Select(x => new Dto { ... })` so the SQL fetches only the
    needed columns.
3.  **Catch** one accidental client-side evaluation, and fix it.

**Result:**

| | Before | After |
|---|---|---|
| Whole entity → DTO | `SELECT` of **6 columns** (incl. `Text`) | `SELECT` of **3 columns**, same 10 rows |
| Client eval → fixed | SQL with **no `WHERE`**: **10,000** rows loaded to keep 90 | `WHERE [q].[Likes] > @minLikes`: **90** rows loaded |

Code and results: [`day-10/piece2/README.md`](../../piece2/README.md).

## 2. Why this matters, in one line each

-   **LINQ hides the SQL.** Two queries that look almost the same in C# can send very different
    SQL. You only know by looking.
-   **Over-fetching is invisible.** Your screen shows 3 fields, but the database reads, sends and
    EF builds all of them.
-   **The worst mistakes give no error.** The client-eval query returned the right answer; it just
    downloaded 111× more rows than needed.

## 3. Key ideas, simply

### 3.1 Query translation

When you write LINQ against `db.Quotes`, EF doesn't run it in C#. It **reads your code like a
recipe** and writes SQL from it.

| Your C# | SQL EF wrote |
|---|---|
| `db.Quotes` | `FROM [Quotes] AS [q]` |
| `.Where(q => q.Category == category)` | `WHERE [q].[Category] = @category` |
| `.OrderByDescending(q => q.Likes)` | `ORDER BY [q].[Likes] DESC` |
| `.Take(10)` | `TOP(@p)` with `@p='10'` |
| full `Quote` objects | all 6 columns in the `SELECT` |
| `.Select(q => new Dto { Id, Author, Likes })` | only `[Id], [Author], [Likes]` |

**Nothing runs until `ToList()`** (or `First()`, `Count()`, `foreach`...). Before that, it's only a
plan being built.

**Everyday example:** you tell a translator what you want and they write the letter in another
language. If you never read the letter, you don't know if they asked for "one shirt" or "the whole
shop."

### 3.2 Logging the SQL

```csharp
.LogTo(Console.WriteLine,
       new[] { DbLoggerCategory.Database.Command.Name },
       LogLevel.Information)
.EnableSensitiveDataLogging()
```

| Piece | Job |
|---|---|
| `LogTo(Console.WriteLine, ...)` | Print EF's log messages in the terminal |
| `DbLoggerCategory.Database.Command.Name` | **Filter:** only "SQL command" messages, no other EF noise |
| `LogLevel.Information` | The "Executed DbCommand" message is at this level |
| `EnableSensitiveDataLogging()` | Show real parameter values (`@category='tech'`) instead of `'?'` |

**Why "dev only":** in production the parameter values can be emails, passwords or card numbers,
and logs get stored, shipped and read by many people.

**How to read one log block:**
```
Executed DbCommand (18ms) [Parameters=[@p='10', @category='tech' (Size = 20)], ...]
SELECT TOP(@p) [q].[Id], [q].[Author], [q].[Likes]
FROM [Quotes] AS [q] ...
```
-   `(18ms)`: how long SQL Server took to **start** answering. It isn't the download time, and the first
    query of a program is always slower (connection + plan compile).
-   `Parameters`: the values sent. `(Size = 20)` comes from `HasMaxLength(20)`.
-   `SELECT ...`: **exactly what ran.** Check two things: the **column list** and the **`WHERE`**.

**Why parameters (`@category`) and not `'tech'` pasted in the SQL?** They protect against SQL
injection, and SQL Server can reuse one plan for `'tech'`, `'art'`, `'life'`...

### 3.3 Projection with a DTO

-   **DTO** (Data Transfer Object): a plain class that only carries data. It's not in the DbContext
    and not a table.
-   Inside `.Select(...)`, EF sees **which properties you use** and asks for **only those columns**.
    It builds the DTOs after the rows arrive.
-   **Free bonus:** DTOs aren't entities, so they're **not tracked** (Task 1's AsNoTracking
    saving, automatically).

**Our result:** 6 columns → 3. `Text` (~150 characters per row) disappeared. The answer was identical
(`Author 136, 995 likes`).

**Everyday example:** you ask the shop for "the name and price of the 10 best-selling shirts,"
not "send me the 10 shirts."

**When it helps most:** wide tables, big text/binary columns, many rows, and list screens and APIs.
It helps little when you need almost every column anyway.

### 3.4 Client-side evaluation

-   **Server side:** SQL Server does the work (filter, sort, count).
-   **Client side:** your C# app does the work, on rows **already downloaded**.

**The switch is `IQueryable` → `IEnumerable`:**

```
db.Quotes  .Where(...)  .OrderBy(...)   |  .AsEnumerable() / .ToList()  |  .Where(...)
<---------- IQueryable: becomes SQL ---->                                <-- runs in C# -->
```

Everything **before** `AsEnumerable()` / `ToList()` goes into the SQL. Everything **after** runs in
C#.

**Our bad query:**
```csharp
db.Quotes.AsEnumerable().Where(q => q.Likes > minLikes).ToList();
```
```sql
-- Parameters=[]
SELECT [q].[Id], [q].[Author], [q].[Category], [q].[CreatedAt], [q].[Likes], [q].[Text]
FROM [Quotes] AS [q]
```
-   There's **no `WHERE`** and **empty parameters**, so SQL Server was never asked to filter.
-   10,000 rows were downloaded, 10,000 entities built and tracked, and 90 kept.
-   **No error, and the correct answer.** Only the log shows it.

**The fix:** keep the `Where` before anything that runs the query.
```sql
-- Parameters=[@minLikes='990']
... WHERE [q].[Likes] > @minLikes
```
This gave 90 rows loaded instead of 10,000.

### 3.5 Loud vs silent client evaluation

| | Loud | Silent |
|---|---|---|
| Example | `.Where(q => IsPopular(q))` (your own C# method) | `.AsEnumerable().Where(...)` or an early `.ToList()` |
| What EF does | **Throws:** "could not be translated" (EF Core 3+) | Runs fine, but filters in C# |
| How you notice | The app crashes in testing | **Only the SQL log** (or slowness in production) |
| Fix | Write the filter with things SQL knows (`q.Likes > 990`) | Move the `Where` before `ToList()`/`AsEnumerable()` |

One exception: EF **allows** an untranslatable method in the **final `Select`** (for example, formatting a
string). It fetches the columns and runs the method in C#. That's fine, because it doesn't change *which
rows* are fetched.

**Where silent client eval hides in real code:**
-   A repository method that returns `IEnumerable<Quote>` instead of `IQueryable<Quote>`. The caller's
    `.Where` then runs in C#.
-   `var all = db.Quotes.ToList();` and then filtering `all` later.
-   `.AsEnumerable()` added "to make an error go away."

## 4. How to check any query (a habit)

1.  Turn on the SQL log in dev.
2.  Run the query once.
3.  Look at the **`SELECT` list**: are these all columns you actually use? If not, use a DTO projection.
4.  Look for the **`WHERE` / `TOP` / `ORDER BY`**: is every filter you wrote there? If not, it's running
    in C#.
5.  Look at **`Parameters`**: is every value you filter by there? An empty `[]` when you filtered by
    something is a red flag (as in Step 3a).

## 5. Gotchas from this task

-   **Don't compare `(ms)` numbers between log lines.** The first query (292 ms) paid the connection and
    plan-compile cost. The bad query looked fast (10 ms) because that number doesn't include
    downloading and building 10,000 objects. The real gap was in the timestamps (~500 ms).
-   **A correct answer doesn't mean a good query.** Steps 3a and 3b both returned 90.
-   **Counting tracked entities = counting rows loaded.** This was a handy trick (from Task 1) to prove
    10,000 vs 90.
-   **We filtered on `Likes`, which has no index.** SQL Server still scans the table in 3b (see Day 8).
    The fix here is about **where** the filter runs, not about indexes.

## 6. Link to Task 1

| Task 1 | Task 2 |
|---|---|
| `AsNoTracking`: skip EF's **notebook** work after rows arrive | DTO projection: fetch **fewer columns**, and no tracking either |
| The saving is in **C#** (time, memory) | The saving is in the **database + network + C#** |
| Same SQL, less EF work | **Different, smaller SQL** |

## 7. One-line summary

> Always read the SQL EF generates. Project to a DTO so the `SELECT` lists only the columns you
> need, and keep every filter before `ToList()`/`AsEnumerable()` so it lands in the `WHERE`. An
> early `AsEnumerable()` downloaded all 10,000 rows to keep 90, with no error.
