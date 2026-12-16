-- Day 9 Task 1 - NON-REPEATABLE READ - SESSION B (the reader). Own tab.
-- Run ONE step at a time: highlight the step, press Ctrl+Shift+E.

USE IsolationLab;
SELECT @@SPID AS SessionB;

---------------------------------------------------------------------------
-- PART 1: READ COMMITTED -> the non-repeatable read HAPPENS
---------------------------------------------------------------------------

-- STEP B1: start a transaction and read Asha's balance
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
BEGIN TRAN;
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id = 1;
-- Expected: 1000.00

-- (now go to tab A, run STEP A2)

-- STEP B3 (after A2): read the SAME row again, inside the SAME transaction
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id = 1;
-- Expected: 1500.00  <-- NON-REPEATABLE READ: same row, same transaction, different value
COMMIT;

-- (now go to tab A, run STEP A4)

---------------------------------------------------------------------------
-- PART 2: REPEATABLE READ -> the non-repeatable read is PREVENTED
---------------------------------------------------------------------------

-- STEP B5 (after A4): start a transaction and read Asha's balance
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
BEGIN TRAN;
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id = 1;
-- Expected: 1000.00 (and B now KEEPS its shared lock on row 1)

-- (now go to tab A, run STEP A6 - it will wait)

-- STEP B7 (while A6 is waiting): read again, then finish
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id = 1;
-- Expected: still 1000.00 - the value did not change under B
COMMIT;
-- At this moment tab A's UPDATE finishes.

-- STEP B8: read once more, outside the transaction
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id = 1;
-- Expected: 1500.00 - A's change happened AFTER B's transaction, not in the middle of it

SET TRANSACTION ISOLATION LEVEL READ COMMITTED;   -- back to the default for this tab
