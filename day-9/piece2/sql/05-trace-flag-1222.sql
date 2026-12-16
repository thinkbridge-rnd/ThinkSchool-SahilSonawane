-- Day 9 Task 2 - OPTIONAL: capture the deadlock with trace flag 1222 (the older way).
-- TF 1222 writes deadlock details as text into the SQL Server error log.

USE master;
GO

-- STEP 1: switch it on for the whole server (-1 = global)
DBCC TRACEON (1222, -1);
DBCC TRACESTATUS (1222);          -- Expected: Status 1, Global 1

-- STEP 2: run the repro again: 00-reset.sql, then 02-deadlock-A/B (A1, B2, A3, B4, B5, A5)

-- STEP 3: read the newest error log entries (newest first).
-- Look for "deadlock-list", "deadlock victim=process...", "process-list", "resource-list".
EXEC xp_readerrorlog 0, 1, NULL, NULL, NULL, NULL, N'desc';

-- STEP 4: switch it off again
DBCC TRACEOFF (1222, -1);
DBCC TRACESTATUS (1222);          -- Expected: Status 0
