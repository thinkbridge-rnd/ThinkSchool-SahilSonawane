-- Run in the VS Code SQL Server extension (Ctrl+Shift+E) after
-- "dotnet ef database update" and "dotnet run".
-- Same Task 1 query, now against tables that EF created from C# classes.

USE QuotesCodeFirstLab;
GO

-- 1. What EF created
SELECT name AS TableName FROM sys.tables ORDER BY name;

-- 2. EF's record of applied migrations
SELECT MigrationId, ProductVersion FROM dbo.__EFMigrationsHistory;

-- 3. The Task 1 query, unchanged
WITH QuoteCounts AS
(
    SELECT AuthorId, COUNT(*) AS QuoteCount
    FROM dbo.Quotes
    GROUP BY AuthorId
),
LatestQuotes AS
(
    SELECT AuthorId, Text, CreatedAt,
           ROW_NUMBER() OVER (PARTITION BY AuthorId
                              ORDER BY CreatedAt DESC, Id DESC) AS rn
    FROM dbo.Quotes
)
SELECT TOP (10)
       a.Id                      AS AuthorId,
       a.Name                    AS Author,
       COALESCE(c.QuoteCount, 0) AS QuoteCount,
       l.Text                    AS MostRecentQuote,
       l.CreatedAt               AS MostRecentAt
FROM dbo.Authors AS a
LEFT JOIN QuoteCounts  AS c ON c.AuthorId = a.Id
LEFT JOIN LatestQuotes AS l ON l.AuthorId = a.Id AND l.rn = 1
ORDER BY QuoteCount DESC, a.Name;
GO
