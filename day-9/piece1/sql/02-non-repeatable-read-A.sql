-- Day 9 Task 1 - NON-REPEATABLE READ - SESSION A (the writer). Own tab.
-- Run ONE step at a time: highlight the step, press Ctrl+Shift+E.
-- Run 00-reset.sql first.

USE IsolationLab;
SELECT @@SPID AS SessionA;

---------------------------------------------------------------------------
-- PART 1: B uses READ COMMITTED -> the non-repeatable read HAPPENS
---------------------------------------------------------------------------

-- (start with tab B, STEP B1)

-- STEP A2 (after B1): change Asha's balance and COMMIT (no BEGIN TRAN = commits at once)
UPDATE dbo.Accounts SET Balance = 1500.00 WHERE Id = 1;
-- Expected: finishes immediately. B's read lock was already released after its read.

-- (now go to tab B, run STEP B3)

-- STEP A4 (after B3): put Asha back to 1000.00 for part 2
UPDATE dbo.Accounts SET Balance = 1000.00 WHERE Id = 1;

---------------------------------------------------------------------------
-- PART 2: B uses REPEATABLE READ -> the non-repeatable read is PREVENTED
---------------------------------------------------------------------------

-- (now go to tab B, run STEP B5)

-- STEP A6 (after B5): try the same change
UPDATE dbo.Accounts SET Balance = 1500.00 WHERE Id = 1;
-- Expected: keeps RUNNING (waiting). B still holds a shared lock on row 1
-- until B's transaction ends.
-- (now go to tab B, run STEP B7)
-- Expected after B7: this UPDATE finishes.
