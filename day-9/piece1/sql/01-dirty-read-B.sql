-- Day 9 Task 1 - DIRTY READ - SESSION B (the reader). Open this file in its own tab.
-- Run ONE step at a time: highlight the step, press Ctrl+Shift+E.

USE IsolationLab;
SELECT @@SPID AS SessionB;          -- must differ from the number shown in tab A

---------------------------------------------------------------------------
-- PART 1: READ UNCOMMITTED -> the dirty read HAPPENS
---------------------------------------------------------------------------

-- STEP B2 (after A1): read Asha's balance while A has NOT committed
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id = 1;
-- Expected: 9999.00 immediately  <-- DIRTY READ: a value A has not committed

-- (now go to tab A, run STEP A3)

-- STEP B4 (after A3): read again
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id = 1;
-- Expected: 1000.00. The 9999.00 that B saw in B2 never really existed.

---------------------------------------------------------------------------
-- PART 2: READ COMMITTED -> the dirty read is PREVENTED
---------------------------------------------------------------------------

-- STEP B6 (after A5): same read, stricter level
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id = 1;
-- Expected: the query keeps RUNNING (waiting). A holds an exclusive lock on row 1,
-- and READ COMMITTED refuses to read uncommitted data.
-- Optional: run 04-lock-monitor.sql in a third tab now to see who is blocking whom.
-- (now go to tab A, run STEP A7)
-- Expected after A7: this query finishes and shows 1000.00. It never saw 9999.00.

-- Note: WITH (NOLOCK) on a table is the same as READ UNCOMMITTED for that table:
-- SELECT Balance FROM dbo.Accounts WITH (NOLOCK) WHERE Id = 1;
