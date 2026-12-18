-- SET STATISTICS IO ON;

-- SELECT [q].[Id], [q].[Author], [q].[OwnerId], [q].[Text]
-- FROM [Quotes] AS [q]
-- WHERE [q].[Author] = N'Author 001';


-- New SQL Query
SELECT [q1].[Author], [q1].[c], [q3].[Text], [q3].[Id]
FROM (
    SELECT [q].[Author], COUNT(*) AS [c]          -- g.Count()
    FROM [Quotes] AS [q]
    GROUP BY [q].[Author]                         -- GroupBy(q => q.Author)
) AS [q1]
LEFT JOIN (
    SELECT [q2].[Text], [q2].[Id], [q2].[Author]
    FROM (
        SELECT [q0].[Text], [q0].[Id], [q0].[Author],
               ROW_NUMBER() OVER(PARTITION BY [q0].[Author] ORDER BY [q0].[Id] DESC) AS [row]
        FROM [Quotes] AS [q0]
    ) AS [q2]
    WHERE [q2].[row] <= 3                         -- OrderByDescending(Id).Take(3)
) AS [q3] ON [q1].[Author] = [q3].[Author]
ORDER BY [q1].[Author], [q3].[Author], [q3].[Id] DESC