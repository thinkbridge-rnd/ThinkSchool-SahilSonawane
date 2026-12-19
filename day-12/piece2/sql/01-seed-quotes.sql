-- Day 11 Task 1: seed data for profiling /api/authors/summary.
-- Adds 50,000 quotes spread across 500 authors (100 quotes each).
-- Run against the local QuotesApi database (the one the API migrated).


SET NOCOUNT ON;

IF NOT EXISTS (SELECT 1 FROM dbo.Quotes WHERE OwnerId = 'perf-seed')
BEGIN
    WITH n AS (
        -- A quick list of numbers 1..50000 (cross join of two system views).
        SELECT TOP (50000) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS i
        FROM sys.all_objects AS a
        CROSS JOIN sys.all_objects AS b
    )
    INSERT INTO dbo.Quotes (Author, Text, OwnerId)
    SELECT
        -- Author 001 .. Author 500. i % 500 spreads each author's rows across
        -- the whole table, like real data inserted over time.
        CONCAT('Author ', RIGHT(CONCAT('000', (i % 500) + 1), 3)),
        CONCAT('Perf quote ', i, ': ',
               REPLICATE('Measure before you guess. ', 5)),
        'perf-seed'
    FROM n;
END;

-- Check: expect about 50,050 quotes (50,000 + the 50 demo quotes) and 500+ authors.
SELECT COUNT(*)               AS TotalQuotes,
       COUNT(DISTINCT Author) AS Authors
FROM dbo.Quotes;
