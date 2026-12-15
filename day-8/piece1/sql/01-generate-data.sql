-- Day 8 Task 1 - step 1: fill dbo.Quotes with 100,000 rows.
-- Run after "dotnet ef database update" has created the table.
-- Safe to rerun: it empties the table first.
-- Every value comes from a formula on the row number i, so each rerun gives the same data.

USE IndexLab;
GO

SET NOCOUNT ON;

TRUNCATE TABLE dbo.Quotes;   -- also resets the identity, so Ids start at 1 again

;WITH Numbers AS
(
    -- 100,000 numbers from a cross join of two system views (each has a few thousand rows).
    SELECT TOP (100000)
           CAST(ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS BIGINT) AS i
    FROM sys.all_objects AS a
    CROSS JOIN sys.all_objects AS b
)
INSERT INTO dbo.Quotes (AuthorId, Category, CreatedAt, Likes, [Text])
SELECT
    CAST((i * 7919) % 1000 + 1 AS INT)                                        AS AuthorId,   -- 1..1000, about 100 rows each
    CHOOSE(CAST(i % 5 AS INT) + 1, 'tech', 'life', 'business', 'science', 'art') AS Category,   -- 5 categories, 20,000 rows each
    DATEADD(MINUTE, CAST((i * 104729) % 1051200 AS INT), '2025-01-01')        AS CreatedAt,  -- spread over 2025-2026, NOT in insert order
    CAST((i * 37) % 1000 AS INT)                                              AS Likes,      -- 0..999
    CONCAT('Quote number ', i, ' ', REPLICATE('x', 150))                      AS [Text]      -- ~170 chars, makes rows wide like real text
FROM Numbers;

-- Quick look at what we made.
SELECT COUNT(*) AS TotalRows,
       COUNT(DISTINCT AuthorId) AS Authors,
       COUNT(DISTINCT Category) AS Categories,
       MIN(CreatedAt) AS FirstDate,
       MAX(CreatedAt) AS LastDate
FROM dbo.Quotes;

-- How many pages the table uses (a full scan reads about this many).
SELECT i.name AS IndexName,
       i.type_desc,
       ps.used_page_count AS Pages,
       ps.row_count AS [Rows]
FROM sys.dm_db_partition_stats AS ps
JOIN sys.indexes AS i
  ON i.object_id = ps.object_id AND i.index_id = ps.index_id
WHERE ps.object_id = OBJECT_ID('dbo.Quotes')
ORDER BY i.index_id;
