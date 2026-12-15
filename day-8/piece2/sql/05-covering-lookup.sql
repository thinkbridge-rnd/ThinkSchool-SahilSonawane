-- Day 8 Task 2: remove a Key Lookup with a covering index (INCLUDE).
-- Run it twice: once at Stage 3 ("before"), once at Stage 4 ("after").
--
-- In the VS Code SQL Server extension:
--   1. Turn on "Enable Actual Plan" in the query editor toolbar.
--   2. Run the whole file (Ctrl+Shift+E).
--   3. Messages tab: two "Table 'Quotes' ... logical reads N" lines, Query D first, then Query B.
--   4. Query Plan tab: the plan for Query D is the one starting
--      "SELECT [Id],[CreatedAt],[Category],[Likes] ...".
--      Before: hover the Key Lookup box and read its "Output List"
--      (those are the columns the index is missing).

USE IndexLab;
GO

SET NOCOUNT ON;

-- Which non-clustered indexes exist, their INCLUDE columns, and their size.
SELECT i.name AS IndexName,
       i.type_desc,
       STUFF((SELECT ', ' + c.name
              FROM sys.index_columns AS ic
              JOIN sys.columns AS c
                ON c.object_id = ic.object_id AND c.column_id = ic.column_id
              WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id
                AND ic.is_included_column = 0
              ORDER BY ic.key_ordinal
              FOR XML PATH('')), 1, 2, '') AS KeyColumns,
       STUFF((SELECT ', ' + c.name
              FROM sys.index_columns AS ic
              JOIN sys.columns AS c
                ON c.object_id = ic.object_id AND c.column_id = ic.column_id
              WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id
                AND ic.is_included_column = 1
              FOR XML PATH('')), 1, 2, '') AS IncludedColumns,
       ps.used_page_count AS Pages,
       ps.used_page_count * 8 AS SizeKB
FROM sys.indexes AS i
JOIN sys.dm_db_partition_stats AS ps
  ON ps.object_id = i.object_id AND ps.index_id = i.index_id
WHERE i.object_id = OBJECT_ID('dbo.Quotes')
ORDER BY i.index_id;

SET STATISTICS IO ON;

-- Query D (the Task 2 query): an author's latest quotes with category and likes.
-- Before: Index Seek on IX_Quotes_AuthorId + Key Lookup for Category and Likes.
-- After:  Index Seek on IX_Quotes_AuthorId_Covering only.
SELECT Id, CreatedAt, Category, Likes
FROM dbo.Quotes
WHERE AuthorId = 42
ORDER BY CreatedAt DESC;

-- Query B (from Task 1), kept for comparison: it needs Text, which is NOT included,
-- so it keeps its Key Lookup even after the change. Covering is per query.
SELECT Id, CreatedAt, [Text]
FROM dbo.Quotes
WHERE AuthorId = 42;

SET STATISTICS IO OFF;
