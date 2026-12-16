-- Day 9 Task 1 - DIRTY READ - SESSION A (the writer). Open this file in its own tab.
-- Run ONE step at a time: highlight the step, press Ctrl+Shift+E.
-- Follow the step numbers across both tabs: A1, B2, A3, B4, ...
-- Run 00-reset.sql first.

USE IsolationLab;
SELECT @@SPID AS SessionA;          -- must differ from the number shown in tab B

---------------------------------------------------------------------------
-- PART 1: B uses READ UNCOMMITTED -> the dirty read HAPPENS
---------------------------------------------------------------------------

-- STEP A1: change Asha's balance but do NOT commit
BEGIN TRAN;
UPDATE dbo.Accounts SET Balance = 9999.00 WHERE Id = 1;
SELECT Id, Owner, Balance FROM dbo.Accounts WHERE Id = 1;   -- A sees its own change: 9999.00

-- (now go to tab B, run STEP B2)

-- STEP A3: cancel. The 9999.00 never officially existed.
ROLLBACK;

-- (now go to tab B, run STEP B4)

---------------------------------------------------------------------------
-- PART 2: B uses READ COMMITTED -> the dirty read is PREVENTED
---------------------------------------------------------------------------

-- STEP A5: same uncommitted change again
BEGIN TRAN;
UPDATE dbo.Accounts SET Balance = 9999.00 WHERE Id = 1;

-- (now go to tab B, run STEP B6 - it will keep running / waiting)

-- STEP A7: cancel. Tab B finishes at this moment.
ROLLBACK;
