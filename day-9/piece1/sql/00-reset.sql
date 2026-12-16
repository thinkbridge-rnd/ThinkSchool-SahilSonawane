-- Day 9 Task 1: put the Accounts table back to its starting state.
-- Run before each demo (and whenever a demo went wrong).
-- If it waits: a tab still has an open transaction. Run ROLLBACK; in tab A and tab B first.

USE IsolationLab;
GO

SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

DELETE FROM dbo.Accounts WHERE Id > 5;          -- remove rows added by the phantom demo

UPDATE dbo.Accounts SET Balance = 1000.00 WHERE Id = 1;
UPDATE dbo.Accounts SET Balance = 2500.00 WHERE Id = 2;
UPDATE dbo.Accounts SET Balance = 1800.00 WHERE Id = 3;
UPDATE dbo.Accounts SET Balance = 3000.00 WHERE Id = 4;
UPDATE dbo.Accounts SET Balance =  500.00 WHERE Id = 5;

DBCC CHECKIDENT ('dbo.Accounts', RESEED, 5) WITH NO_INFOMSGS;   -- next new account gets Id 6 again

SELECT Id, Owner, Branch, Balance FROM dbo.Accounts ORDER BY Id;   -- expect the 5 starting rows
