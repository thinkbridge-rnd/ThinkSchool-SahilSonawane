# Day 9 Task 2: Reproduce and resolve a deadlock

Two sessions force a classic two-resource deadlock, the deadlock graph is captured with
Extended Events, and the deadlock is fixed by consistent lock ordering.

Uses the `IsolationLab` database and `Accounts` table from Task 1 (`day-9/piece1`),
in the same SQL Server container. No schema change, so this folder holds only SQL scripts.

## Scenario: two bank transfers at the same time

| Session | Transfer | First UPDATE | Second UPDATE |
|---|---|---|---|
| A | 100 from Asha (Id 1) to Ravi (Id 2) | Asha (row 1) | Ravi (row 2) |
| B | 50 from Ravi (Id 2) to Asha (Id 1) | Ravi (row 2) | Asha (row 1) |

Each transfer debits first, then credits, so the two sessions lock the same two rows in
opposite orders.

## Files

| File | What it does |
|---|---|
| `sql/00-reset.sql` | Asha 1000, Ravi 2500 |
| `sql/01-xe-create-session.sql` | Creates and starts the Extended Events session `DeadlockCapture` (`xml_deadlock_report`, ring buffer) |
| `sql/02-deadlock-A.sql` / `-B.sql` | Repro: opposite lock order |
| `sql/03-read-deadlock-graph.sql` | Reads the graph from `DeadlockCapture` and `system_health`, plus a readable summary |
| `sql/04-fixed-A.sql` / `-B.sql` | Fix: both lock the lower Id first |
| `sql/05-trace-flag-1222.sql` | Optional: the same capture with trace flag 1222 and the error log |

Run each A/B pair in two query tabs, one step at a time, in step order.

## 1. Repro

Scripts: `sql/02-deadlock-A.sql` (session 53), `sql/02-deadlock-B.sql` (session 69)

```sql
-- A1 (Session A): debit Asha -> X lock on row 1
BEGIN TRAN;
UPDATE dbo.Accounts SET Balance = Balance - 100 WHERE Id = 1;

-- B2 (Session B): debit Ravi -> X lock on row 2
SET DEADLOCK_PRIORITY LOW;          -- B volunteers to be the victim
BEGIN TRAN;
UPDATE dbo.Accounts SET Balance = Balance - 50 WHERE Id = 2;

-- A3 (Session A): credit Ravi -> needs row 2 -> waits for B
UPDATE dbo.Accounts SET Balance = Balance + 100 WHERE Id = 2;

-- B4 (Session B): credit Asha -> needs row 1 -> waits for A -> circle
UPDATE dbo.Accounts SET Balance = Balance + 50 WHERE Id = 1;
```

Result in session B, about 1 second after B4:

```
Msg 1205, Level 13, State 51, Line 18
Transaction (Process ID 69) was deadlocked on lock resources with another process
and has been chosen as the deadlock victim. Rerun the transaction.
```

A's A3 then finished, and after A's COMMIT: Asha 900.00, Ravi 2600.00.
Only A's transfer happened; B's whole transaction was rolled back.

## 2. Deadlock graph

Captured by the `DeadlockCapture` Extended Events session and by the built-in `system_health`
session (same event, 2026-12-16 07:12:50 UTC). Full XML: `sql/03-read-deadlock-graph.sql`.
The key parts, without the `stackFrames` (internal addresses):

```xml
<deadlock>
  <victim-list><victimProcess id="processd005604e8" /></victim-list>
  <process-list>
    <process id="processd005604e8" spid="69" priority="-5" logused="240" lockMode="X"
             waitresource="KEY: 6:72057594045792256 (8194443284a0)" waittime="1078"
             isolationlevel="read committed (2)">
      <inputbuf> UPDATE dbo.Accounts SET Balance = Balance + 50 WHERE Id = 1; </inputbuf>
    </process>
    <process id="processd00423088" spid="53" priority="0" logused="240" lockMode="X"
             waitresource="KEY: 6:72057594045792256 (61a06abd401c)" waittime="59462"
             isolationlevel="read committed (2)">
      <inputbuf> UPDATE dbo.Accounts SET Balance = Balance + 100 WHERE Id = 2; </inputbuf>
    </process>
  </process-list>
  <resource-list>
    <keylock objectname="IsolationLab.dbo.Accounts" indexname="PK_Accounts" mode="X">
      <owner-list><owner id="processd00423088" mode="X" /></owner-list>          <!-- A owns Asha -->
      <waiter-list><waiter id="processd005604e8" mode="X" requestType="wait" /></waiter-list>
    </keylock>
    <keylock objectname="IsolationLab.dbo.Accounts" indexname="PK_Accounts" mode="X">
      <owner-list><owner id="processd005604e8" mode="X" /></owner-list>          <!-- B owns Ravi -->
      <waiter-list><waiter id="processd00423088" mode="X" requestType="wait" /></waiter-list>
    </keylock>
  </resource-list>
</deadlock>
```

| Row | Owner (X) | Waiter (X) |
|---|---|---|
| Asha (key 8194443284a0) | A, spid 53 | B, spid 69 |
| Ravi (key 61a06abd401c) | B, spid 69 | A, spid 53 |

A holds Asha and waits for Ravi; B holds Ravi and waits for Asha: a cycle. Both had used the
same log (240 bytes), and B had `DEADLOCK_PRIORITY LOW` (priority -5), so B was the victim.

## 3. Fix: consistent lock ordering

Rule: every transaction updates the accounts in the same order, **lowest Id first**, no matter
which way the money moves. Session A is unchanged (Asha is already first). Session B now
credits Asha first, then debits Ravi: same money movement, same lock order as A.

Scripts: `sql/04-fixed-A.sql`, `sql/04-fixed-B.sql`

```sql
-- A1 (Session A): Asha first
BEGIN TRAN;
UPDATE dbo.Accounts SET Balance = Balance - 100 WHERE Id = 1;

-- B2 (Session B): Asha first too -> waits for A (plain blocking, B holds nothing yet)
BEGIN TRAN;
UPDATE dbo.Accounts SET Balance = Balance + 50 WHERE Id = 1;

-- A3, A4 (Session A): Ravi is free, then commit -> B2 finishes
UPDATE dbo.Accounts SET Balance = Balance + 100 WHERE Id = 2;
COMMIT;

-- B3, B4 (Session B): then Ravi, then commit
UPDATE dbo.Accounts SET Balance = Balance - 50 WHERE Id = 2;
COMMIT;
```

Result: B2 waited until A committed, then both transfers succeeded: Asha 950.00
(1000 - 100 + 50), Ravi 2550.00 (2500 + 100 - 50). No Msg 1205, and `03-read-deadlock-graph.sql`
still shows only the one deadlock from the repro (07:12:50).

**Why it works:** a deadlock needs a cycle (A waits for B while B waits for A). When every
transaction locks the rows in the same order, whoever gets the first row can always get the
second, so the others only queue behind it: waiting becomes a line, never a circle.

## Other ways to reduce deadlocks

- Keep transactions short, so locks are held for less time.
- Index the columns in WHERE clauses, so statements lock only the rows they need (seeks, not scans).
- For "read, then update" patterns, take the update lock up front: `SELECT ... WITH (UPDLOCK)`.
- Always add retry logic for error 1205 in the application: deadlocks can be reduced, not ruled out.
