-- Day 9 Task 1 - PHANTOM READ - SESSION B (the reader). Own tab.
-- Run ONE step at a time: highlight the step, press Ctrl+Shift+E.

USE IsolationLab;
SELECT @@SPID AS SessionB;

---------------------------------------------------------------------------
-- PART 1: REPEATABLE READ -> the phantom read HAPPENS
---------------------------------------------------------------------------

-- STEP B1: start a transaction and read the SET of Pune accounts
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
BEGIN TRAN;
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Branch = N'Pune' ORDER BY Id;
-- Expected: 3 rows (Asha, Ravi, Dev)

-- (now go to tab A, run STEP A2)

-- STEP B3 (after A2): read the SAME set again, inside the SAME transaction
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Branch = N'Pune' ORDER BY Id;
-- Expected: 4 rows - Nisha appeared  <-- PHANTOM READ: a new row joined the set
COMMIT;

-- (now go to tab A, run STEP A4)

---------------------------------------------------------------------------
-- PART 2: SERIALIZABLE -> the phantom read is PREVENTED
---------------------------------------------------------------------------

-- STEP B5 (after A4): start a transaction and read the set of Pune accounts
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;
BEGIN TRAN;
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Branch = N'Pune' ORDER BY Id;
-- Expected: 3 rows (and B now holds RANGE locks over what it read)

-- (now go to tab A, run STEP A6 - it will wait)

-- STEP B7 (while A6 is waiting): read the set again, then finish
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Branch = N'Pune' ORDER BY Id;
-- Expected: still 3 rows - no phantom
COMMIT;
-- At this moment tab A's INSERT finishes.

-- STEP B8: read once more, outside the transaction
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Branch = N'Pune' ORDER BY Id;
-- Expected: 4 rows - Nisha was added AFTER B's transaction, not in the middle of it

SET TRANSACTION ISOLATION LEVEL READ COMMITTED;   -- back to the default for this tab

-- Note: there is no index on Branch, so B's query reads the whole table and
-- SERIALIZABLE locks the whole key range. Even a new MUMBAI account would wait.
-- An index on Branch would let it lock only the Pune range.
