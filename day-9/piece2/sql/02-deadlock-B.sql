-- Day 9 Task 2 - DEADLOCK REPRO - SESSION B. Open this file in its own tab.
-- Transfer 50 from Ravi (Id 2) to Asha (Id 1): debit first, then credit.
-- That is the OPPOSITE lock order to session A -> deadlock.
-- Run ONE step at a time: highlight the step, press Ctrl+Shift+E.

USE IsolationLab;
SELECT @@SPID AS SessionB;

-- STEP B2 (after A1): start the transfer, debit Ravi -> B now holds an X lock on row 2
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
SET DEADLOCK_PRIORITY LOW;          -- B volunteers to be the victim, so the result is predictable
BEGIN TRAN;
UPDATE dbo.Accounts SET Balance = Balance - 50 WHERE Id = 2;    -- Ravi

-- (now go to tab A, run STEP A3 - it will wait)

-- STEP B4 (while A3 is waiting): credit Asha -> needs row 1, which A holds
UPDATE dbo.Accounts SET Balance = Balance + 50 WHERE Id = 1;    -- Asha
-- Now A waits for B (row 2) and B waits for A (row 1): a circle.
-- Expected within ~5 seconds, in this tab:
--   Msg 1205, Level 13, State ...
--   Transaction (Process ID nn) was deadlocked on lock resources with another process
--   and has been chosen as the deadlock victim. Rerun the transaction.

-- STEP B5 (after the error): check that B's whole transaction was rolled back
SELECT @@TRANCOUNT AS OpenTransactions;   -- Expected: 0 (the victim's transaction is gone)
SET DEADLOCK_PRIORITY NORMAL;             -- back to the default for this tab

-- (now go to tab A, run STEP A5)
