# Day 8 -- Task 1: Clustered vs non-clustered indexes

## 1. What was the goal?

Build **one clustered index** and **two non-clustered indexes** on a table with
about 100,000 rows, then prove what each one does with numbers:

-   `SET STATISTICS IO ON`, which gives **logical reads** (pages read) before and after each index
-   the **actual execution plan**, which shows how SQL Server found the rows
-   **one line on the write-side cost**, because indexes are not free

To hand in: the index DDL, a query that uses each index, the logical reads
before and after, and the write-cost line.

**Result:**

| Query | Index it uses | Reads before | Reads after |
|---|---|---|---|
| A: one week, newest first | Clustered `(CreatedAt, Id)` | 5,000 + Sort | **52** |
| B: one author's quotes | Non-clustered `(AuthorId)` | 5,027 | **318** |
| C: likes for one category in one month | Non-clustered covering `(Category, CreatedAt) INCLUDE (Likes)` | 210 | **7** |

The cost: the same 5,000-row insert went from **221 ms and 3 MB of log** (heap) to
**1,423 ms and 31 MB of log** (all three indexes).

Code and results: [`day-8/piece1/README.md`](../../piece1/README.md).

## 2. Why this matters, in one line each

-   **Indexes are the main tool for making reads fast.** Query C went from
    reading the whole table to reading 7 pages.
-   **Every index slows down every write.** Each INSERT, UPDATE and DELETE has
    to keep every index up to date.
-   **Logical reads are the fair way to compare queries.** Time changes from run
    to run, but the number of pages read for the same data and plan does not.

## 3. The basic ideas, in simple words

### 3.1 Pages

SQL Server stores everything in **8 KB pages**. A "logical read" is one page
read from memory. Our table had about 20 rows per page, so 100,000 rows took
about **5,000 pages**. A full scan therefore costs about 5,000 reads.

### 3.2 Heap: a table with no clustered index

Rows sit in **no particular order**, wherever there was space. To find
anything, SQL Server has to read **every page** (Table Scan).
Think of a pile of papers on a desk.

### 3.3 Clustered index: the table itself, sorted

-   The **rows themselves** are stored in key order, inside a B-tree
    (a sorted tree of pages: root, middle levels, leaf pages).
-   The leaf pages **are** the table, with all columns.
-   Only **one** clustered index per table, because rows can be stored in only one order.
-   Think of a phone book sorted by name: the book **is** the data.

### 3.4 Non-clustered index: a separate sorted list with pointers

-   A **separate** B-tree that holds only the key columns plus a pointer to the row.
-   On a table with a clustered index, the pointer is the **clustered key**
    (here `CreatedAt, Id`). On a heap, it is a row id (RID).
-   You can have **many** non-clustered indexes.
-   Think of the index at the back of a textbook: it tells you the page, then
    you turn to that page.

### 3.5 Key Lookup: "turning to the page"

If the query needs a column that is **not** in the non-clustered index,
SQL Server goes back to the clustered index for every matching row to fetch it.
That is a **Key Lookup**, and it costs about 3 reads per row (one per tree level).
On a heap the same thing is called a **RID Lookup**.

### 3.6 Covering index: no lookups at all

An index **covers** a query when every column the query uses is in the index,
either as a key or as an **INCLUDE** column.

-   **Key columns** are sorted, so you can seek and filter on them.
-   **INCLUDE columns** are only stored in the leaf pages. They are not sorted, but
    they are there, so no lookup is needed.

## 4. Setup: code-first with EF Core

The table and every index were created by **EF Core migrations**, not by
hand-written `CREATE TABLE`. The SQL scripts were only used to fill and measure
the table from the VS Code SQL Server extension.

### 4.1 The model

```csharp
public class Quote
{
    public int Id { get; set; }
    public int AuthorId { get; set; }      // plain int, NOT a foreign key
    public string Category { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public int Likes { get; set; }
    public string Text { get; set; } = "";
}
```

**Why no `Author` class:** if `AuthorId` were a foreign key, EF would create an index
on it **automatically**. We wanted to add every index ourselves, so we could
measure "before" and "after".

### 4.2 The Stage switch

```csharp
public static readonly int Stage = 0;   // raised to 1, 2, 3, one migration each

q.HasKey(x => x.Id).IsClustered(false);  // PK is NONCLUSTERED, so the table starts as a heap

if (Stage >= 1)
    q.HasIndex(x => new { x.CreatedAt, x.Id }).IsUnique().IsClustered()
        .HasDatabaseName("CIX_Quotes_CreatedAt_Id");

if (Stage >= 2)
    q.HasIndex(x => x.AuthorId).HasDatabaseName("IX_Quotes_AuthorId");

if (Stage >= 3)
    q.HasIndex(x => new { x.Category, x.CreatedAt }).IncludeProperties(x => x.Likes)
        .HasDatabaseName("IX_Quotes_Category_CreatedAt");
```

| Stage | Migration | What it adds |
|---|---|---|
| 0 | `CreateQuotesHeap` | The table, with `PRIMARY KEY NONCLUSTERED (Id)`, so it is a heap |
| 1 | `AddClusteredCreatedAt` | Clustered index on `(CreatedAt, Id)` |
| 2 | `AddAuthorIndex` | Non-clustered index on `AuthorId` |
| 3 | `AddCategoryCoveringIndex` | Non-clustered on `(Category, CreatedAt) INCLUDE (Likes)` |

-   **Why the primary key is NONCLUSTERED:** by default SQL Server makes the
    primary key the clustered index. Turning that off frees the one clustered
    slot for `CreatedAt`.
-   **Why `Id` is in the clustered key:** two quotes can have the same
    `CreatedAt`. Adding `Id` makes the key **unique**, so SQL Server doesn't have
    to add a hidden "uniquifier".
-   **Why `static readonly` and not `const`:** with `const`, the compiler sees
    `if (0 >= 1)`, knows it can never be true, and warns "unreachable code" (CS0162).

### 4.3 The data (`01-generate-data.sql`)

100,000 rows built with **one set-based INSERT**, with no loop:

-   **Numbers 1..100,000** come from `ROW_NUMBER()` over `sys.all_objects CROSS JOIN sys.all_objects`.
-   **Every value is a formula on the row number**, so each rerun gives the same data:
    -   `AuthorId = (i * 7919) % 1000 + 1` gives 1,000 authors with about 100 rows each.
    -   `Category = CHOOSE(i % 5 + 1, 'tech', ...)` gives 5 categories with 20,000 rows each.
    -   `CreatedAt = DATEADD(MINUTE, (i * 104729) % 1051200, '2025-01-01')` spreads
        rows over 2 years in **random order**, not insert order.
    -   `Text = CONCAT('Quote number ', i, ' ', REPLICATE('x', 150))` makes rows
        wide, like real text.
-   **`CAST(... AS BIGINT)`** is needed because `i * 104729` overflows `INT`.
-   **`TRUNCATE TABLE`** empties the table and resets the identity, so it's safe to rerun.

### 4.4 The generated DDL

From `dotnet ef migrations script CreateQuotesHeap AddCategoryCoveringIndex`:

```sql
CREATE UNIQUE CLUSTERED INDEX [CIX_Quotes_CreatedAt_Id] ON [Quotes] ([CreatedAt], [Id]);
CREATE INDEX [IX_Quotes_AuthorId] ON [Quotes] ([AuthorId]);
CREATE INDEX [IX_Quotes_Category_CreatedAt] ON [Quotes] ([Category], [CreatedAt]) INCLUDE ([Likes]);
```

`CREATE INDEX` without a type is **NONCLUSTERED** by default.

## 5. The three queries, stage by stage

| Query | Stage 0 (heap) | Stage 1 (+clustered) | Stage 2 (+AuthorId) | Stage 3 (+covering) |
|---|---|---|---|---|
| A | 5,000 + Worktable | **52** | 52 | 52 |
| B | 5,000 | 5,027 | **318** | 318 |
| C | 5,000 | 210 | 210 | **7** |

### A. One week, newest first (clustered index)

```sql
SELECT Id, AuthorId, Category, CreatedAt, Likes
FROM dbo.Quotes
WHERE CreatedAt >= '2025-06-01' AND CreatedAt < '2025-06-08'
ORDER BY CreatedAt DESC;
```

-   **Before:** a Table Scan (5,000 reads), then a **Sort** of 959 rows. The sort
    shows up as the `Worktable` line in STATISTICS IO.
-   **After:** a **Clustered Index Seek**. SQL Server jumps to June 1 in the tree and
    reads one week of rows: 959 rows at about 20 per page is about 50 pages, so 52 reads.
-   **The Sort is gone.** The rows are already stored in date order, and SQL Server
    can read them **backwards** for `DESC`.
-   **The clustered index is ideal for range queries** (`BETWEEN`, `>=` and `<`,
    "latest N"), because the matching rows sit next to each other.

### B. One author's quotes (non-clustered index + Key Lookup)

```sql
SELECT Id, CreatedAt, [Text]
FROM dbo.Quotes
WHERE AuthorId = 42;
```

-   **Stage 1:** 5,027 reads. Nothing is sorted by AuthorId, so it is a Clustered
    Index **Scan** of every page. The extra 27 pages are the tree's upper levels.
-   **After:** **Index Seek** on `IX_Quotes_AuthorId` (100 rows), then a
    **Key Lookup** on the clustered index for each row, joined by a Nested Loops.
-   **Why 318:** about 3 reads to seek, plus 100 lookups × about 3 reads each.
    The Key Lookup was **99% of the plan cost**.
-   **Why the lookup is needed:** the index holds `AuthorId`, plus `CreatedAt` and `Id`
    for free (as the clustered key pointer), but **not `Text`**.
-   **The tipping point:** lookups are cheap for 100 rows. For thousands of rows
    they cost more than a full scan, and the optimizer will choose the scan instead.

### C. Likes for one category in one month (covering index)

```sql
SELECT COUNT(*) AS QuoteCount, SUM(Likes) AS TotalLikes
FROM dbo.Quotes
WHERE Category = N'tech'
  AND CreatedAt >= '2025-06-01' AND CreatedAt < '2025-07-01';
```

-   **Stage 1 surprise: 5,000 down to 210** before its own index existed. The clustered
    index on `CreatedAt` let SQL Server read only June (about 4,100 rows), and it
    filtered `tech` inside that.
-   **After: 7 reads.** It seeks on `(Category = 'tech', CreatedAt in June)` and reads
    `Likes` from the same leaf pages. There is **no lookup**, because every column is in the index.
-   **The index rows are tiny** (Category + CreatedAt + Likes + the clustered key),
    so hundreds fit on one page, compared with about 20 full table rows.
-   **Column order matters:** `Category` first (equality), then `CreatedAt` (range).
    The other order would read all categories for June, then filter.

## 6. The write-side cost

`03-measure-writes.sql` inserts 5,000 rows in a transaction, reads the log
numbers, then **ROLLBACK**s.

| Stage | Elapsed ms | Log KB | Log records |
|---|---|---|---|
| 0 (heap + PK) | 221 | 3,146 | 10,017 |
| 1 (+clustered) | 418 | 25,309 | 10,300 |
| 2 (+AuthorId) | 881 | 28,238 | 15,411 |
| 3 (+covering) | 1,423 | 31,340 | 20,512 |

**One line:** each index added about one log record per inserted row (10k, then 15k, then
20.5k), and because the new rows' CreatedAt, AuthorId and Category values arrive in
random order, every index also split full pages. The insert ended up **about 6 times
slower with 10 times more log**.

### 6.1 Log records: one per index per row

-   Heap + PK: 2 entries per row, so about 10,000 records.
-   Each new non-clustered index adds about 5,000 more.
-   **Every index is one more structure to update** on each INSERT, on each DELETE,
    and on each UPDATE that changes one of its columns.

### 6.2 Page splits: why stage 1 jumped from 3 MB to 25 MB

-   **A heap** adds new rows at the end. That's cheap.
-   **A clustered index** must put each row **in its sorted place**. Our pages were
    100% full, and the new rows had random dates, so almost every insert landed
    inside a full page.
-   SQL Server then **splits** the page: it moves half the rows to a new page and
    logs the move. The clustered index grew from **5,027 to 9,043 pages** for
    5,000 rows.
-   **Lessons:**
    -   An **ever-increasing** clustered key (IDENTITY, insert time) avoids this,
        because new rows always go at the end.
    -   A **random** key (like a random GUID) splits pages constantly.
    -   **Fill factor** (leaving free space on each page) reduces splits, at the cost of more pages to read.

### 6.3 ROLLBACK does not undo the splits

After the rollback the row count was back to 100,000, but the extra pages stayed.

-   **Mistake I made:** I ran 03 twice in stage 2. The second run fitted its rows
    into the half-empty split pages and showed only **3.6 MB** of log instead of
    **28 MB**.
-   **Fix:** run `01`, then `02`, then `03` **once**, for every stage.
-   **In general:** measure from the same starting state each time.

## 7. What I learned (practical points)

### 7.1 Reading STATISTICS IO

```
Table 'Quotes'. Scan count 1, logical reads 318, physical reads 0, ...
```

-   **logical reads**: pages read from memory. This is the number to compare.
-   **physical reads / read-ahead reads**: pages read from disk. These depend on what's already cached.
-   **`Worktable`**: temporary storage SQL Server used for a sort or spool.
    This is a sign the query is doing extra work.
-   The lines appear in the **same order as the queries**.

### 7.2 Reading an execution plan

-   **Read right to left.** The right-most operators fetch the data, and the left ones combine it.
-   The arrow labels show **rows**. "Rows: 100 of 104.977" means actual vs estimated.
-   The % above each operator is its share of the estimated cost.

| Operator | Means |
|---|---|
| Table Scan | Heap, reads every page |
| Clustered Index Scan | Reads every page of the table, in key order |
| Clustered Index Seek | Jumps to a range of the table |
| Index Seek | Jumps to a range of a non-clustered index |
| Key Lookup / RID Lookup | Goes back to the table for missing columns, once per row |
| Sort | The order wasn't available from an index |

-   In the VS Code SQL Server extension: turn on **Enable Actual Plan** in the editor
    toolbar, then run. Plans appear in the **Query Plan** tab, one per statement.

### 7.3 Choosing indexes

1.  **Clustered:** choose a column that is narrow, unique (or made unique), rarely changes,
    and is used for ranges or ordering. Ever-increasing is best for writes.
2.  **Non-clustered:** choose the columns in `WHERE` and `JOIN`, putting **equality columns
    before range columns**.
3.  **INCLUDE** the extra columns a frequent query selects, to remove Key Lookups.
    Don't include everything, because that copies the table.
4.  **Every index has a cost**: disk (sizes are in `sys.dm_db_partition_stats`), memory,
    and slower writes. Add an index for a real query, not "just in case".
5.  **The clustered key is copied into every non-clustered index** as the pointer.
    A wide clustered key makes every other index bigger.

### 7.4 EF Core index API

| Fluent API | SQL |
|---|---|
| `HasKey(x => x.Id).IsClustered(false)` | `PRIMARY KEY NONCLUSTERED` |
| `HasIndex(...).IsClustered()` | `CLUSTERED INDEX` |
| `HasIndex(...).IsUnique()` | `UNIQUE` |
| `HasIndex(...).IncludeProperties(x => x.Likes)` | `INCLUDE ([Likes])` |
| `HasIndex(...).HasDatabaseName("...")` | Index name |
| `HasIndex(...).IsDescending(...)` | `DESC` key columns |

-   `dotnet ef migrations script <From> <To>` shows the exact SQL a migration runs.
    `<From>` itself is **not** included.

## 8. Commands used

The commands are run from `C:\Thinkschool`, then from `day-8\piece1`.

```powershell
git switch master; git pull; git switch -c day-8-task-1

docker compose -p day7-piece3 -f day-7\piece3\docker-compose.yml down          # free port 1433
docker compose -p day8-piece1 -f day-8\piece1\docker-compose.yml up -d

cd day-8\piece1
dotnet build
dotnet ef migrations add CreateQuotesHeap          # Stage = 0
dotnet ef database update
dotnet run                                         # shows stage, migrations, row count

# Then for Stage = 1, 2, 3 (edit IndexLabDbContext.cs first):
dotnet ef migrations add AddClusteredCreatedAt     # Stage = 1
dotnet ef migrations add AddAuthorIndex            # Stage = 2
dotnet ef migrations add AddCategoryCoveringIndex  # Stage = 3
dotnet ef database update                          # after each one

dotnet ef migrations script CreateQuotesHeap AddCategoryCoveringIndex -o sql\04-index-ddl.sql
```

In the SQL Server extension, after each stage: run `01-generate-data.sql`, then
`02-measure-reads.sql` (actual plan on), then `03-measure-writes.sql` once.

## 9. What would break this?

| If someone... | What happens | How to fix / avoid |
|---|---|---|
| Makes `AuthorId` a foreign key with a navigation property | EF creates `IX_Quotes_AuthorId` in the first migration, so there's no "before" | Keep it a plain int, or measure before adding the FK |
| Leaves the PK clustered (the default) | `IsClustered()` on CreatedAt fails: only one clustered index per table | `HasKey(...).IsClustered(false)` |
| Uses `CreatedAt` alone as a unique clustered key | Duplicate dates fail the insert | Add `Id` to the key |
| Removes the `BIGINT` cast in 01 | Arithmetic overflow error | Keep `CAST(... AS BIGINT)` |
| Runs 03 twice without rerunning 01 | The second run shows a much smaller log (fills the split pages) | 01, then 02, then 03 once |
| Measures reads after running 03 | The heap or index has extra empty pages, so more reads | Rerun 01 first |
| Adds `Text` to the SELECT of Query C | The index no longer covers it, so Key Lookups come back | INCLUDE only what the query needs, or accept the lookups |
| Swaps the covering index order to `(CreatedAt, Category)` | It seeks on June but reads all 5 categories, so more reads | Equality column first, range column second |
| Queries `WHERE YEAR(CreatedAt) = 2025` | A function on the column blocks the seek, so it scans | Write a range: `>= '2025-01-01' AND < '2026-01-01'` |
| Adds an index for every column | Reads are fast, but every insert slows down and storage grows | Index for real, frequent queries |
| Changes `Stage` but forgets `migrations add` | The model and database differ, and `dotnet run` lists nothing pending | Always `migrations add` + `database update` |

## 10. Quick questions to test myself

-   **Clustered vs non-clustered?** Clustered = the table itself, sorted (only one).
    Non-clustered = a separate sorted copy of some columns plus a pointer (many).
-   **What is a heap?** A table with no clustered index. Rows are in no order, so a search scans everything.
-   **What is a logical read?** One 8 KB page read from memory.
-   **Why did Query A lose its Sort?** The clustered index already stores rows in
    CreatedAt order, and SQL Server reads it backwards for DESC.
-   **Why does Query B still cost 318 reads?** 100 Key Lookups to fetch `Text`,
    which isn't in `IX_Quotes_AuthorId`.
-   **How would you remove those lookups?** `INCLUDE (Text)` in the AuthorId index.
    That makes the index much bigger, because Text is the widest column.
-   **What makes an index "covering"?** Every column the query uses is in the index (key or INCLUDE).
-   **Key column vs INCLUDE column?** Key = sorted, can seek and filter. INCLUDE = only stored at the leaf, no lookup needed.
-   **Why did Query C improve at stage 1?** The clustered index narrowed it to June first.
-   **What is the write cost of an index?** One more structure to update per row, more log, and page splits when the key is random.
-   **What is a page split, and how do you avoid it?** Inserting into a full page moves
    half of it to a new page. Avoid it with an ever-increasing clustered key or free space (fill factor).
-   **Does ROLLBACK undo page splits?** No. The rows go, but the pages stay.
-   **Where is the clustered key stored besides the table?** In every non-clustered index, as the row pointer.
