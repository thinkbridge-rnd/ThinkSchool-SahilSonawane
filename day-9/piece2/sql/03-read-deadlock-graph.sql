-- Day 9 Task 2: read the captured deadlock graph(s).
-- Run after the repro (any tab).

USE master;
GO

-- 1. Every deadlock graph captured in memory, from our session and from system_health.
--    Click a DeadlockGraph cell to open the full XML.
--    (To see it as a picture: save the XML as a .xdl file and open it in SSMS.)
;WITH Targets AS
(
    SELECT s.name AS XeSession, CAST(t.target_data AS XML) AS TargetXml
    FROM sys.dm_xe_sessions AS s
    JOIN sys.dm_xe_session_targets AS t
      ON t.event_session_address = s.address
    WHERE s.name IN (N'DeadlockCapture', N'system_health')
      AND t.target_name = N'ring_buffer'
)
SELECT tg.XeSession,
       e.value('@timestamp', 'datetime2(0)')                    AS EventTimeUtc,
       e.query('(data[@name="xml_report"]/value/deadlock)[1]')  AS DeadlockGraph
FROM Targets AS tg
CROSS APPLY tg.TargetXml.nodes('RingBufferTarget/event[@name="xml_deadlock_report"]') AS ev(e)
ORDER BY EventTimeUtc DESC;

-- 2. The newest graph from DeadlockCapture, turned into readable tables.
DECLARE @g XML =
(
    SELECT TOP (1) e.query('(data[@name="xml_report"]/value/deadlock)[1]')
    FROM sys.dm_xe_sessions AS s
    JOIN sys.dm_xe_session_targets AS t
      ON t.event_session_address = s.address
    CROSS APPLY (SELECT CAST(t.target_data AS XML) AS x) AS tx
    CROSS APPLY tx.x.nodes('RingBufferTarget/event[@name="xml_deadlock_report"]') AS ev(e)
    WHERE s.name = N'DeadlockCapture' AND t.target_name = N'ring_buffer'
    ORDER BY e.value('@timestamp', 'datetime2(0)') DESC
);

IF @g IS NULL
    SELECT 'No deadlock captured yet by DeadlockCapture. Run 01, then the repro.' AS Info;

-- 2a. The processes (the two sessions): who was the victim, what each was running.
SELECT p.value('@spid', 'int')                         AS Spid,
       CASE WHEN p.value('@id', 'varchar(50)')
                 = @g.value('(deadlock/victim-list/victimProcess/@id)[1]', 'varchar(50)')
            THEN 'VICTIM' ELSE 'survivor' END          AS Outcome,
       p.value('@isolationlevel', 'varchar(50)')       AS IsolationLevel,
       p.value('@priority', 'int')                     AS DeadlockPriority,
       p.value('@lockMode', 'varchar(10)')             AS LockModeWanted,
       p.value('@waitresource', 'varchar(200)')        AS WaitingFor,
       p.value('@logused', 'int')                      AS LogBytesUsed,
       LTRIM(RTRIM(p.value('(inputbuf)[1]', 'nvarchar(max)'))) AS StatementText
FROM @g.nodes('deadlock/process-list/process') AS pl(p);

-- 2b. The resources (the two rows): who owned each one, and who was waiting for it.
SELECT r.value('local-name(.)', 'varchar(50)')                 AS ResourceType,   -- keylock = a row in an index
       r.value('@objectname', 'nvarchar(300)')                 AS ObjectName,
       r.value('@indexname', 'nvarchar(300)')                  AS IndexName,
       r.value('(owner-list/owner/@id)[1]', 'varchar(50)')     AS OwnerProcess,
       r.value('(owner-list/owner/@mode)[1]', 'varchar(10)')   AS OwnerMode,
       r.value('(waiter-list/waiter/@id)[1]', 'varchar(50)')   AS WaiterProcess,
       r.value('(waiter-list/waiter/@mode)[1]', 'varchar(10)') AS WaiterMode
FROM @g.nodes('deadlock/resource-list/*') AS rl(r);

-- 2c. Map the process ids used in 2b to SPIDs.
SELECT p.value('@id', 'varchar(50)') AS ProcessId,
       p.value('@spid', 'int')       AS Spid
FROM @g.nodes('deadlock/process-list/process') AS pl(p);
