-- Day 8 Task 1 - step 3: the write-side cost of indexes.
-- Run at every stage, right after 02-measure-reads.sql.
-- It inserts 5,000 rows inside a transaction, measures, then ROLLS BACK,
-- so the table is unchanged afterwards (always 100,000 rows).

USE IndexLab;
GO

SET NOCOUNT ON;

DECLARE @start DATETIME2(7) = SYSDATETIME();

BEGIN TRAN;

;WITH Numbers AS
(
    SELECT TOP (5000)
           CAST(100000 + ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS BIGINT) AS i
    FROM sys.all_objects AS a
    CROSS JOIN sys.all_objects AS b
)
INSERT INTO dbo.Quotes (AuthorId, Category, CreatedAt, Likes, [Text])
SELECT
    CAST((i * 7919) % 1000 + 1 AS INT),
    CHOOSE(CAST(i % 5 AS INT) + 1, 'tech', 'life', 'business', 'science', 'art'),
    DATEADD(MINUTE, CAST((i * 104729) % 1051200 AS INT), '2025-01-01'),
    CAST((i * 37) % 1000 AS INT),
    CONCAT('Quote number ', i, ' ', REPLICATE('x', 150))
FROM Numbers;

-- Measure while the transaction is still open.
-- Every index on the table has to get its own entry for each new row,
-- so more indexes = more log written and more time.
SELECT
    5000                                           AS RowsInserted,
    DATEDIFF(MILLISECOND, @start, SYSDATETIME())   AS ElapsedMs,
    dt.database_transaction_log_bytes_used / 1024  AS LogKB,
    dt.database_transaction_log_record_count       AS LogRecords
FROM sys.dm_tran_database_transactions AS dt
WHERE dt.transaction_id = CURRENT_TRANSACTION_ID()
  AND dt.database_id = DB_ID();

ROLLBACK;

-- Space each index takes (indexes cost disk as well as write time).
SELECT i.name AS IndexName,
       i.type_desc,
       ps.used_page_count AS Pages,
       ps.used_page_count * 8 AS SizeKB
FROM sys.dm_db_partition_stats AS ps
JOIN sys.indexes AS i
  ON i.object_id = ps.object_id AND i.index_id = ps.index_id
WHERE ps.object_id = OBJECT_ID('dbo.Quotes')
ORDER BY i.index_id;

SELECT COUNT(*) AS RowsAfterRollback FROM dbo.Quotes;   -- should be 100000
