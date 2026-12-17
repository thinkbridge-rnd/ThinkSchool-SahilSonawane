-- Day 10 Task 1: fill dbo.Quotes with exactly 10,000 rows.

USE TrackingLab;
GO

SET NOCOUNT ON;

TRUNCATE TABLE dbo.Quotes;

;WITH Numbers AS
(
    SELECT TOP (10000)
           ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS i
    FROM sys.all_objects AS a
    CROSS JOIN sys.all_objects AS b
)
INSERT INTO dbo.Quotes (Author, Category, [Text], CreatedAt, Likes)
SELECT
    CONCAT('Author ', i % 500 + 1),
    CHOOSE(i % 5 + 1, 'tech', 'life', 'business', 'science', 'art'),
    CONCAT('Quote number ', i, ': ', REPLICATE('x', 130)),
    DATEADD(MINUTE, i * 37, '2025-01-01'),
    i * 37 % 1000
FROM Numbers;

SELECT COUNT(*) AS TotalRows,
       COUNT(DISTINCT Author) AS Authors,
       MIN(CreatedAt) AS FirstDate,
       MAX(CreatedAt) AS LastDate
FROM dbo.Quotes;