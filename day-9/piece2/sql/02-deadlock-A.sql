-- Day 9 Task 2 - DEADLOCK REPRO - SESSION A. Open this file in its own tab.
-- Transfer 100 from Asha (Id 1) to Ravi (Id 2): debit first, then credit.
-- Run ONE step at a time: highlight the step, press Ctrl+Shift+E.
-- Order across both tabs: A1, B2, A3, B4, A5.
-- Run 00-reset.sql and 01-xe-create-session.sql first.

USE IsolationLab;
SELECT @@SPID AS SessionA;

-- STEP A1: start the transfer, debit Asha -> A now holds an X lock on row 1
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
SET DEADLOCK_PRIORITY NORMAL;
BEGIN TRAN;
UPDATE dbo.Accounts SET Balance = Balance - 100 WHERE Id = 1;   -- Asha

-- (now go to tab B, run STEP B2)

-- STEP A3: credit Ravi -> needs row 2, which B holds
UPDATE dbo.Accounts SET Balance = Balance + 100 WHERE Id = 2;   -- Ravi
-- Expected: keeps RUNNING (waiting for B).
-- (now go to tab B, run STEP B4 -> that closes the circle)
-- Expected within ~5 seconds: B is chosen as the deadlock victim, and this UPDATE finishes.

-- STEP A5: finish A's transfer
COMMIT;
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id IN (1, 2) ORDER BY Id;
-- Expected: Asha 900.00, Ravi 2600.00 -> only A's transfer happened; B's was rolled back.
