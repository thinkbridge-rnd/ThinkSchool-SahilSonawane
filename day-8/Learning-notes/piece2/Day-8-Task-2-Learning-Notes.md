# Day 8 -- Task 2: Covering indexes and INCLUDE columns

## 1. What was the goal?

A **covering index** answers a query entirely from the index, so SQL Server never
has to go back to the table. The task:

1.  Take a query whose plan shows a **Key Lookup**.
2.  Add an index with **INCLUDE** columns so the lookup disappears.
3.  **Prove it** with the plan (before and after) and the logical reads.

To hand in: the "before" plan (with the Key Lookup), the index with INCLUDE,
the "after" plan (lookup gone), and the logical-reads delta.

**Result:**

| | Before | After |
|---|---|---|
| Index | `IX_Quotes_AuthorId (AuthorId)` | `IX_Quotes_AuthorId_Covering (AuthorId) INCLUDE (Category, Likes)` |
| Plan | Index Seek + Nested Loops + **Key Lookup** (99% of cost) | **Index Seek only** |
| Logical reads | 318 | **3** |
| Index size | 425 pages | 492 pages (+16%) |

Code and results: [`day-8/piece2/README.md`](../../piece2/README.md).

## 2. Why this matters, in one line each

-   **Key Lookups are the most common reason an "indexed" query is still slow.**
    The index finds the rows quickly, then every row costs another trip to the table.
-   **INCLUDE is the cheapest fix:** it copies a few narrow columns into the index
    leaf, without changing how the index is sorted.
-   **The plan tells you exactly what to include:** the Key Lookup's Output List
    names the missing columns.

## 3. The setup

-   **No new tables.** The same `IndexLab.Quotes` table from Task 1 (100,000 rows,
    clustered index on `CreatedAt, Id`).
-   `day-8/piece1` was copied to `day-8/piece2` and run in its own container
    (`-p day8-piece2`, volume `indexlab2-sqlserver-data`).
-   `dotnet ef database update` on the fresh server applied the four Task 1 migrations,
    so the starting point was exactly the end of Task 1 (Stage 3).
-   **Stage 4** was added to `IndexLabDbContext`:

```csharp
if (Stage >= 4)
{
    q.HasIndex(x => x.AuthorId)
        .IncludeProperties(x => new { x.Category, x.Likes })
        .HasDatabaseName("IX_Quotes_AuthorId_Covering");
}
else if (Stage >= 2)
{
    q.HasIndex(x => x.AuthorId)
        .HasDatabaseName("IX_Quotes_AuthorId");
}
```

-   **Why `else if`:** both indexes have the same key (`AuthorId`), so the covering
    one **replaces** the plain one. Keeping both would be a **duplicate index**:
    double the write cost, and no benefit.
-   The migration `AddAuthorCoveringIndex` generated:

```sql
DROP INDEX [IX_Quotes_AuthorId] ON [Quotes];
CREATE INDEX [IX_Quotes_AuthorId_Covering] ON [Quotes] ([AuthorId]) INCLUDE ([Category], [Likes]);
```

## 4. The query

```sql
-- Query D: an author's latest quotes with category and likes
SELECT Id, CreatedAt, Category, Likes
FROM dbo.Quotes
WHERE AuthorId = 42
ORDER BY CreatedAt DESC;
```

**Why this query and not Task 1's Query B (`SELECT Id, CreatedAt, Text`)?**
Query B's missing column is `Text` (about 340 bytes per row). Including it would
copy the widest column into the index, making it nearly as big as the table
(about 5,000 pages). Query D's missing columns are narrow, which is what INCLUDE is for.

## 5. Before and after

### 5.1 Before: Key Lookup

```
SELECT <- Nested Loops (Inner Join) <- Index Seek  [IX_Quotes_AuthorId]       100 rows, 1%
                                    <- Key Lookup  [CIX_Quotes_CreatedAt_Id]  100 rows, 99%
```

-   **Index Seek** finds author 42's 100 rows in `IX_Quotes_AuthorId`. That's cheap: 1% of the cost.
-   **Key Lookup** then runs **100 times**, once per row, walking the clustered index
    from root to leaf (about 3 pages each) to fetch `Category` and `Likes`.
-   **Nested Loops** joins each seek row with its lookup.
-   **318 reads** = about 3 (seek) + 100 × about 3 (lookups) + a few extra.

### 5.2 After: covering Index Seek

```
SELECT <- Index Seek [IX_Quotes_AuthorId_Covering]   100 of 100 rows
```

-   **One operator.** All four columns come from the index leaf:
    -   `AuthorId` is the key
    -   `CreatedAt` and `Id` are the clustered key pointer, there for free
    -   `Category` and `Likes` are the INCLUDE columns
-   **3 reads:** about 2 pages to walk down the tree, and 1 leaf page that holds
    all 100 of author 42's rows next to each other.
-   **Query D's share of the script cost fell from 43.35% to 0.79%.**

### 5.3 Query B, for comparison

Query B still read **318** with a Key Lookup after the change, because it needs
`Text`, which isn't included. **An index covers a query, not a table.**

## 6. Concepts in depth

### 6.1 What a non-clustered index row contains

| Part | Here | Where it is stored |
|---|---|---|
| Key columns | `AuthorId` | Every level of the tree (sorted) |
| Clustered key (the row pointer) | `CreatedAt, Id` | Added automatically |
| INCLUDE columns | `Category, Likes` | Leaf level only (not sorted) |

-   **Don't INCLUDE the clustered key columns.** They're already there.
    That's why `Id` and `CreatedAt` were left out.
-   On a **heap**, the pointer is a RID (file, page, slot), so nothing comes for free.

### 6.2 Key column vs INCLUDE column

| | Key column | INCLUDE column |
|---|---|---|
| Stored at | Every level of the tree | Leaf level only |
| Sorted? | Yes | No |
| Can seek, filter or ORDER BY on it | Yes | No, it can only be returned (or filtered after the seek) |
| Size limit | 1,700 bytes total for a non-clustered key | No key limit, and even `nvarchar(max)` is allowed |
| Effect on size | Bigger at every level | Bigger only at the leaf |

**Rule:** columns you **search or sort on** go in the **key**. Columns you only
**return** go in **INCLUDE**.

### 6.3 Why the lookup is expensive

-   The cost is **rows × tree depth**. For 100 rows that's about 300 reads.
    For 10,000 rows it's about 30,000, which is more than scanning the whole 5,000-page table.
-   That point is the **tipping point**. Past it, the optimizer stops using the index
    and scans instead. That's a common surprise: "I have an index, why is it scanning?"
-   A covering index removes the per-row cost completely, so it keeps working for
    much larger result sets.

### 6.4 The plan tells you what to INCLUDE

-   Hover over the **Key Lookup** box and read its **Output List**. Those are the
    columns the index is missing (here `Category, Likes`).
-   If the Key Lookup also has a **Predicate**, a `WHERE` column is missing too.
    That one may belong in the **key**, not in INCLUDE.

### 6.5 A bonus: no Sort for `ORDER BY CreatedAt DESC`

A non-clustered index on `AuthorId` is effectively sorted by
`(AuthorId, CreatedAt, Id)`, because the clustered key is part of its row
identifier. So for a single author, the rows already come out in date order.
SQL Server reads them backwards for `DESC` and never needs a Sort operator.
The plan had no Sort, both before and after.

### 6.6 The cost of covering

-   **Size:** the index grew from **425 to 492 pages (+16%)**, because Category and
    Likes are copied into every leaf row.
-   **Writes:** an INSERT or DELETE touches the leaf anyway, but an **UPDATE of `Likes`
    or `Category` now also has to update this index**. Likes changes often in a real app.
-   **Duplicate data:** the same values now live in two places, and SQL Server keeps them in sync.
-   **`SELECT *` breaks covering.** Add any column that isn't in the index and the
    Key Lookup comes back.

### 6.7 When to use a covering index

-   ✅ Frequent, important queries that return a **few narrow columns**.
-   ✅ When the plan shows a Key Lookup that is most of the cost.
-   ❌ Wide columns (`Text`, `nvarchar(max)`) unless the query is critical.
-   ❌ "Just in case" includes, or one big index that includes everything.
-   ❌ A second index with the same key: **widen the existing one** instead (as done here).

## 7. A data quirk I noticed

All of author 42's rows were `art` with 43 likes. The generator's formulas cause this:
every row of one author shares the same `i % 1000`, so `i % 5` (category) and
`(i * 37) % 1000` (likes) are also the same. It doesn't change the reads or the plan,
because the index still stores both values for every row. With more realistic data
(for example, `ABS(CHECKSUM(NEWID()))`) the values would vary.

## 8. Commands used

From `C:\Thinkschool`, then `day-8\piece2`:

```powershell
robocopy day-8\piece1 day-8\piece2 /E /XD bin obj .vs

docker compose -p day8-piece1 -f day-8\piece1\docker-compose.yml down     # free port 1433
docker compose -p day8-piece2 -f day-8\piece2\docker-compose.yml up -d

cd day-8\piece2
dotnet build
dotnet ef database update            # applies the 4 Task 1 migrations (Stage 3)
dotnet run                           # Model stage: 3, no pending migrations

# SQL Server extension: 01-generate-data.sql, then 05-covering-lookup.sql (actual plan on) = BEFORE

# Set Stage = 4 in IndexLabDbContext.cs
dotnet build
dotnet ef migrations add AddAuthorCoveringIndex     # Up(): DropIndex + CreateIndex with SqlServer:Include
dotnet ef database update

# SQL Server extension: 05-covering-lookup.sql again = AFTER

dotnet ef migrations script AddCategoryCoveringIndex AddAuthorCoveringIndex -o sql\06-covering-ddl.sql
```

**Reading the plan for the right query:** `05` runs three statements, so the
Query Plan tab shows three plans. The first is the index-list query (big, full of
system tables). Query D's plan is the one whose header starts
`SELECT [Id],[CreatedAt],[Category],[Likes]`.

## 9. What would break this?

| If someone... | What happens | How to fix / avoid |
|---|---|---|
| Adds `Text` to Query D's SELECT | The Key Lookup comes back (Text isn't included) | Include only what the query needs, or accept the lookup |
| Writes `SELECT *` | Key Lookup for all the missing columns | Select only the columns you need |
| Adds the covering index **next to** the old one | Two indexes with the same key: double the write cost, and the old one is useless | Replace (widen) the existing index |
| INCLUDEs `Id` and `CreatedAt` | Nothing gained: they're already there as the clustered key | Leave the clustered key columns out |
| Puts `Category` and `Likes` in the **key** instead | Works for this query, but makes every tree level bigger and sorts by columns we never search on | Key = search/sort, INCLUDE = return |
| Filters `WHERE AuthorId = 42 AND Likes > 10` | Still covered: `Likes` is in the leaf, so the filter runs after the seek (a residual predicate) | Fine. Put it in the key only if it's the main search column |
| Filters only `WHERE Likes > 10` | The index can't seek on an INCLUDE column, so it scans | Needs an index with `Likes` as a **key** |
| Includes `Text` "to cover Query B too" | The index grows to about the size of the table, and writes get much slower | Only for a critical query, and measure first |
| Updates `Likes` very often | Every update now also changes this index | Weigh read gains against write cost |
| Reads the first plan in the Query Plan tab | Sees a huge system-table plan, not Query D | Find the plan whose header matches the query |

## 10. Quick questions to test myself

-   **What is a covering index?** One that contains every column a query uses,
    so the query never touches the table.
-   **What is a Key Lookup?** A trip to the clustered index for each row the
    non-clustered index found, to fetch the missing columns.
-   **How do you know which columns to INCLUDE?** The Key Lookup's Output List in the plan.
-   **Key column vs INCLUDE column?** Key: sorted, every level, can seek.
    INCLUDE: leaf only, not sorted, can only be returned or filtered after the seek.
-   **Why weren't `Id` and `CreatedAt` included?** They're the clustered key, which
    every non-clustered index already carries.
-   **Why replace the old index instead of adding a new one?** Same key, so the old
    one is redundant. Duplicates only add write cost.
-   **What were the reads before and after?** 318 → 3.
-   **Why did Query B stay at 318?** It needs `Text`, which isn't included.
    Covering is per query.
-   **What did covering cost?** The index grew 425 → 492 pages (+16%), and updates to
    Category or Likes now also change the index.
-   **What is the tipping point?** The row count where lookups cost more than a scan,
    so the optimizer stops using the index.
-   **Why is there no Sort for `ORDER BY CreatedAt DESC`?** For one AuthorId, the index rows
    are already in clustered-key order (CreatedAt, Id), so SQL Server just reads them backwards.
