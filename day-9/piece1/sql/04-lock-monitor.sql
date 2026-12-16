-- Day 9 Task 1 - LOCK MONITOR. Open in a THIRD tab.
-- Run it while one tab is waiting, to see WHY it waits.

USE IsolationLab;
GO

-- 1. Database settings. With is_read_committed_snapshot_on = 0, READ COMMITTED
--    uses locks (readers wait for writers), which is what these demos rely on.
SELECT name,
       is_read_committed_snapshot_on,
       snapshot_isolation_state_desc
FROM sys.databases
WHERE name = 'IsolationLab';

-- 2. Who is waiting, and for whom.
SELECT r.session_id          AS WaitingSession,
       r.blocking_session_id AS BlockedBy,
       r.wait_type,
       r.wait_time           AS WaitMs,
       t.text                AS WaitingStatement
FROM sys.dm_exec_requests AS r
CROSS APPLY sys.dm_exec_sql_text(r.sql_handle) AS t
WHERE r.blocking_session_id <> 0;

-- 3. Each user session's isolation level and open transactions.
SELECT s.session_id,
       CASE s.transaction_isolation_level
            WHEN 1 THEN 'READ UNCOMMITTED'
            WHEN 2 THEN 'READ COMMITTED'
            WHEN 3 THEN 'REPEATABLE READ'
            WHEN 4 THEN 'SERIALIZABLE'
            WHEN 5 THEN 'SNAPSHOT'
            ELSE 'UNSPECIFIED'
       END AS IsolationLevel,
       s.open_transaction_count
FROM sys.dm_exec_sessions AS s
WHERE s.is_user_process = 1
  AND s.database_id = DB_ID('IsolationLab');

-- 4. The locks held or requested in this database.
--    request_mode: S = shared (read), X = exclusive (write), IX/IS = intent,
--    RangeS-S = SERIALIZABLE range lock, RangeI-N = insert waiting on a range.
--    request_status: GRANT = has it, WAIT = waiting for it.
SELECT l.request_session_id AS Session,
       l.resource_type,
       l.resource_description,
       l.request_mode,
       l.request_status
FROM sys.dm_tran_locks AS l
WHERE l.resource_database_id = DB_ID('IsolationLab')
  AND l.resource_type <> 'DATABASE'
ORDER BY l.request_session_id, l.resource_type;
