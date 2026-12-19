-- Day 11 Task 2: execution plans AFTER the fix.
-- Run in VS Code mssql against QuotesDb with "Enable Actual Plan" on.
SET STATISTICS IO, TIME ON;

-- Plan A: the OLD per-author query (Task 1), now that IX_Quotes_Author exists.
-- Before: Clustered Index Scan, 50.1K rows read, 2,371 logical reads.
SELECT [q].[Id], [q].[Author], [q].[OwnerId], [q].[Text]
FROM [Quotes] AS [q]
WHERE [q].[Author] = N'Author 001';

-- Plan B: the NEW single query the endpoint sends (copied from the EF log).
SELECT [q1].[Author], [q1].[c], [q3].[Text], [q3].[Id]
FROM (
    SELECT [q].[Author], COUNT(*) AS [c]
    FROM [Quotes] AS [q]
    GROUP BY [q].[Author]
) AS [q1]
LEFT JOIN (
    SELECT [q2].[Text], [q2].[Id], [q2].[Author]
    FROM (
        SELECT [q0].[Text], [q0].[Id], [q0].[Author],
               ROW_NUMBER() OVER(PARTITION BY [q0].[Author] ORDER BY [q0].[Id] DESC) AS [row]
        FROM [Quotes] AS [q0]
    ) AS [q2]
    WHERE [q2].[row] <= 3
) AS [q3] ON [q1].[Author] = [q3].[Author]
ORDER BY [q1].[Author], [q3].[Author], [q3].[Id] DESC;
