-- Day 9 Task 2: create an Extended Events session that captures deadlock graphs.
-- Run ONCE, before the repro.
--
-- Extended Events (XE) = SQL Server's built-in event recorder.
-- The event "xml_deadlock_report" fires every time the deadlock monitor picks a victim,
-- and carries the full deadlock graph as XML.
-- Target "ring_buffer" = keep the events in memory (no files to manage).
--
-- Note: the built-in "system_health" session ALREADY records xml_deadlock_report.
-- This script creates our own session so the capture is explicit.

USE master;
GO

IF EXISTS (SELECT 1 FROM sys.server_event_sessions WHERE name = N'DeadlockCapture')
    DROP EVENT SESSION DeadlockCapture ON SERVER;    -- start clean (also clears old captures)
GO

CREATE EVENT SESSION DeadlockCapture ON SERVER
    ADD EVENT sqlserver.xml_deadlock_report
    ADD TARGET package0.ring_buffer
    WITH (STARTUP_STATE = OFF);                      -- don't restart it when SQL Server restarts
GO

ALTER EVENT SESSION DeadlockCapture ON SERVER STATE = START;
GO

-- Both sessions should be listed as running.
SELECT name AS RunningXeSession, create_time
FROM sys.dm_xe_sessions
WHERE name IN (N'DeadlockCapture', N'system_health');
