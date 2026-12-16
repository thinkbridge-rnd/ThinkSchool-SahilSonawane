-- Day 9 Task 2 - THE FIX - SESSION B. Open this file in its own tab.
-- B: Ravi (2) -> Asha (1). Lower Id = Asha, so B now touches Asha FIRST:
-- credit Asha, then debit Ravi. Same money movement, same lock order as A.
-- Run ONE step at a time.

USE IsolationLab;
SELECT @@SPID AS SessionB;

-- STEP B2 (after A1): lock row 1 first -> A holds it, so this WAITS (plain blocking)
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
SET DEADLOCK_PRIORITY NORMAL;
BEGIN TRAN;
UPDATE dbo.Accounts SET Balance = Balance + 50 WHERE Id = 1;    -- Asha (lower Id first)
-- Expected: keeps RUNNING until A commits (STEP A4). B holds nothing yet,
-- so there is no circle - just a queue.

-- STEP B3 (after A4): then row 2
UPDATE dbo.Accounts SET Balance = Balance - 50 WHERE Id = 2;    -- Ravi

-- STEP B4: finish and check
COMMIT;
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id IN (1, 2) ORDER BY Id;
-- Expected: Asha 950.00 (1000 - 100 + 50), Ravi 2550.00 (2500 + 100 - 50).
-- Both transfers succeeded. No Msg 1205.
