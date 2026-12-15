-- Day 8 Task 1 - step 2: measure logical reads for the three queries.
-- Run this once at every stage (0 heap, 1, 2, 3) and copy the numbers into README.md.
--
-- In the VS Code SQL Server extension:
--   1. Turn on the actual execution plan (the "Enable Actual Plan" button in the
--      query editor toolbar) before you run, so the plan shows next to the results.
--   2. Run the whole file (Ctrl+Shift+E).
--   3. Logical reads are in the Messages tab: "Table 'Quotes'. Scan count 1, logical reads N".
--      Messages appear in query order: A, then B, then C.

USE IndexLab;
GO

SET NOCOUNT ON;

-- Which indexes exist right now.
SELECT i.name AS IndexName, i.type_desc, i.is_unique, i.is_primary_key
FROM sys.indexes AS i
WHERE i.object_id = OBJECT_ID('dbo.Quotes')
ORDER BY i.index_id;

SET STATISTICS IO ON;

-- Query A (uses the CLUSTERED index on CreatedAt, Id):
-- one week of quotes, newest first. About 960 rows.
SELECT Id, AuthorId, Category, CreatedAt, Likes
FROM dbo.Quotes
WHERE CreatedAt >= '2025-06-01' AND CreatedAt < '2025-06-08'
ORDER BY CreatedAt DESC;

-- Query B (uses NON-CLUSTERED index 1 on AuthorId):
-- every quote by one author. About 100 rows.
-- Text is not in the index, so expect a Key Lookup (or RID Lookup) in the plan.
SELECT Id, CreatedAt, [Text]
FROM dbo.Quotes
WHERE AuthorId = 42;

-- Query C (uses NON-CLUSTERED index 2, the covering one on Category, CreatedAt INCLUDE Likes):
-- likes for one category in one month. Every column it needs is in the index.
SELECT COUNT(*) AS QuoteCount, SUM(Likes) AS TotalLikes
FROM dbo.Quotes
WHERE Category = N'tech'
  AND CreatedAt >= '2025-06-01' AND CreatedAt < '2025-07-01';

SET STATISTICS IO OFF;
