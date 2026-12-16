-- Day 9 Task 1 - PHANTOM READ - SESSION A (the writer). Own tab.
-- Run ONE step at a time: highlight the step, press Ctrl+Shift+E.
-- Run 00-reset.sql first.

USE IsolationLab;
SELECT @@SPID AS SessionA;

---------------------------------------------------------------------------
-- PART 1: B uses REPEATABLE READ -> the phantom read HAPPENS
---------------------------------------------------------------------------

-- (start with tab B, STEP B1)

-- STEP A2 (after B1): open a NEW Pune account and commit
INSERT INTO dbo.Accounts (Owner, Branch, Balance) VALUES (N'Nisha', N'Pune', 1200.00);
-- Expected: finishes immediately. REPEATABLE READ only locks rows that already
-- existed when B read them; a brand-new row is not covered.

-- (now go to tab B, run STEP B3)

-- STEP A4 (after B3): remove Nisha again for part 2
DELETE FROM dbo.Accounts WHERE Owner = N'Nisha';

---------------------------------------------------------------------------
-- PART 2: B uses SERIALIZABLE -> the phantom read is PREVENTED
---------------------------------------------------------------------------

-- (now go to tab B, run STEP B5)

-- STEP A6 (after B5): try the same insert
INSERT INTO dbo.Accounts (Owner, Branch, Balance) VALUES (N'Nisha', N'Pune', 1200.00);
-- Expected: keeps RUNNING (waiting). B holds a RANGE lock over what it read,
-- so no new row can be inserted into it until B's transaction ends.
-- (now go to tab B, run STEP B7)
-- Expected after B7: this INSERT finishes.
