SET STATISTICS IO ON;

SELECT [q].[Id], [q].[Author], [q].[OwnerId], [q].[Text]
FROM [Quotes] AS [q]
WHERE [q].[Author] = N'Author 001';