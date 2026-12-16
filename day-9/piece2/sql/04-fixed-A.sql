-- Day 9 Task 2 - THE FIX - SESSION A. Open this file in its own tab.
-- Rule: every transfer locks the LOWER Id first, whatever the direction of the money.
-- A: Asha (1) -> Ravi (2). Lower Id = Asha, so A is unchanged: debit Asha, then credit Ravi.
-- Run ONE step at a time. Order across both tabs: A1, B2, A3, A4, B3, B4.
-- Run 00-reset.sql first.

USE IsolationLab;
SELECT @@SPID AS SessionA;

-- STEP A1: lock row 1 first
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
SET DEADLOCK_PRIORITY NORMAL;
BEGIN TRAN;
UPDATE dbo.Accounts SET Balance = Balance - 100 WHERE Id = 1;   -- Asha (lower Id first)

-- (now go to tab B, run STEP B2 - it will wait for row 1)

-- STEP A3: then row 2 - nobody holds it, so this finishes at once
UPDATE dbo.Accounts SET Balance = Balance + 100 WHERE Id = 2;   -- Ravi

-- STEP A4: finish. B's waiting UPDATE finishes at this moment.
COMMIT;

-- (now go to tab B, run STEP B3 and STEP B4)
