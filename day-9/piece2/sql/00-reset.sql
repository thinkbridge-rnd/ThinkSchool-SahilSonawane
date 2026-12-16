-- Day 9 Task 2: put Asha and Ravi back to their starting balances.
-- Run before the repro and before the fix.
-- If it waits: a tab still has an open transaction. Run ROLLBACK; in tab A and tab B first.

USE IsolationLab;
GO

IF @@TRANCOUNT > 0 ROLLBACK;                       -- only affects THIS tab's session

SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

DELETE FROM dbo.Accounts WHERE Id > 5;             -- leftovers from Task 1's phantom demo
UPDATE dbo.Accounts SET Balance = 1000.00 WHERE Id = 1;   -- Asha
UPDATE dbo.Accounts SET Balance = 2500.00 WHERE Id = 2;   -- Ravi
DBCC CHECKIDENT ('dbo.Accounts', RESEED, 5) WITH NO_INFOMSGS;

SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id IN (1, 2) ORDER BY Id;
-- Expected: Asha 1000.00, Ravi 2500.00
