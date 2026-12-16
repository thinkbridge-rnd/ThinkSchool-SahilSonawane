# Day 9 -- Task 2: Reproduce and resolve a deadlock

## 1. What was the goal?

Deadlocks are a design smell you must be able to diagnose. The task:

1.  **Force** a classic two-resource deadlock across two sessions.
2.  **Capture** the deadlock graph (Extended Events or trace flag 1222).
3.  **Fix** it with consistent lock ordering.

To hand in: the repro scripts, the deadlock graph (or the victim message), and the fix,
with one line on why it works.

**Result:**

| | Repro | Fix |
|---|---|---|
| Lock order | A: Asha → Ravi. B: Ravi → Asha (**opposite**) | A and B: Asha → Ravi (**same**) |
| What happened | Deadlock. B got **Msg 1205** and was rolled back | B waited (blocking), then both succeeded |
| Final balances | Asha 900, Ravi 2600 (only A's transfer) | Asha 950, Ravi 2550 (both transfers) |
| Deadlock graph | Captured by `DeadlockCapture` and `system_health` | No new graph |

Code and results: [`day-9/piece2/README.md`](../../piece2/README.md).

## 2. Why this matters, in one line each

-   **The victim's whole transaction is thrown away.** In an app that's a failed request
    (for example, a payment error) unless the code retries.
-   **Deadlocks are usually a design problem, not bad luck:** code paths that lock the
    same things in different orders.
-   **The deadlock graph tells you exactly what happened:** which sessions, which statements,
    which rows, which locks. You can't fix what you can't see.

## 3. Key ideas, simply

### 3.1 Blocking vs deadlock

| | Blocking (Task 1) | Deadlock (Task 2) |
|---|---|---|
| Shape | A **line**: B waits for A | A **circle**: A waits for B **and** B waits for A |
| Ends | When A commits or rolls back | Never on its own. SQL Server must kill one |
| Result | Both finish (B just later) | One transaction rolled back, **error 1205** |
| Normal? | Yes, every busy system has it | No. It's a sign the design should be fixed |

**Everyday example:** two people in a narrow corridor, each holding one door and needing
the other one. Neither lets go, so nobody can pass.

### 3.2 The deadlock monitor and the victim

-   A background task, the **deadlock monitor**, looks for cycles about every 5 seconds
    (more often once it starts finding them).
-   When it finds one, it picks a **victim** and **rolls back the victim's whole transaction**.
    The other session then continues.
-   **How the victim is chosen:**
    1.  The lowest **`DEADLOCK_PRIORITY`** first (`LOW` = -5, `NORMAL` = 0, `HIGH` = 5, or -10..10).
    2.  If equal, the one that's **cheapest to roll back** (the least log used).
-   The victim gets:

```
Msg 1205, Level 13
Transaction (Process ID 69) was deadlocked on lock resources with another process
and has been chosen as the deadlock victim. Rerun the transaction.
```

"Rerun the transaction" is the hint: the correct reaction in an app is to **retry**.

### 3.3 The four conditions for a deadlock

A deadlock needs **all four**. Remove any one and it can't happen.

| Condition | In our repro | Can we remove it? |
|---|---|---|
| **Mutual exclusion**: only one session can hold the lock | X locks on rows | No, that's how writes work |
| **Hold and wait**: hold one lock while waiting for another | A holds Asha and waits for Ravi | Partly (short transactions, lock everything up front) |
| **No preemption**: a lock can't be taken away | SQL Server never steals a lock | No, except by killing a victim |
| **Circular wait**: a cycle of waiting | A → Ravi → B → Asha → A | ✅ **Yes: lock in a consistent order.** This is the fix |

## 4. Setup

-   The **same `IsolationLab` database and `Accounts` table** from Task 1. No schema change,
    so `day-9/piece2` has **only SQL scripts and a README** (no EF project, no migration).
-   Only two rows are used: **Asha (Id 1, 1000)** and **Ravi (Id 2, 2500)**.
-   The scenario is **two bank transfers at the same time**. Both "debit first, then credit",
    which sounds sensible, but it makes them lock the rows in opposite orders.

| Session | Transfer | First UPDATE | Second UPDATE |
|---|---|---|---|
| A | 100 Asha → Ravi | Asha (row 1) | Ravi (row 2) |
| B | 50 Ravi → Asha | Ravi (row 2) | Asha (row 1) |

## 5. Capturing the deadlock: Extended Events

### 5.1 What Extended Events (XE) is

SQL Server's built-in **event recorder**. You choose **events** (things that happen) and a
**target** (where to store them).

```sql
CREATE EVENT SESSION DeadlockCapture ON SERVER
    ADD EVENT sqlserver.xml_deadlock_report     -- fires when a victim is chosen
    ADD TARGET package0.ring_buffer             -- keep events in memory
    WITH (STARTUP_STATE = OFF);

ALTER EVENT SESSION DeadlockCapture ON SERVER STATE = START;
```

| Piece | Meaning |
|---|---|
| `xml_deadlock_report` | The event that carries the full deadlock graph as XML |
| `ring_buffer` | An in-memory target: no files, and old events drop off when it's full |
| `event_file` (not used) | A target that writes `.xel` files, which survive a restart |
| `STARTUP_STATE = OFF` | Don't restart the session when SQL Server restarts |

### 5.2 `system_health`: already recording, for free

-   SQL Server has a built-in XE session, **`system_health`**, that is always on and already
    records `xml_deadlock_report`.
-   Our repro was captured by **both** sessions with the same timestamp (07:12:50 UTC).
-   **On a real server, look in `system_health` first.** The deadlock is probably already there,
    even if nobody set anything up.

### 5.3 Reading the graph out of the ring buffer

```sql
SELECT CAST(t.target_data AS XML) ...                     -- the whole buffer as XML
CROSS APPLY x.nodes('RingBufferTarget/event[@name="xml_deadlock_report"]') AS ev(e)
SELECT e.query('(data[@name="xml_report"]/value/deadlock)[1]')   -- just the <deadlock> part
```

-   `sys.dm_xe_sessions` + `sys.dm_xe_session_targets` = the running sessions and their targets.
-   `.nodes()` splits XML into rows, `.value()` reads one value, `.query()` returns an XML fragment.
-   The VS Code extension shows the graph as **XML**. To see it as a **picture**, save the
    `<deadlock>` XML as a `.xdl` file and open it in SSMS.

### 5.4 Trace flag 1222 (the older way)

```sql
DBCC TRACEON (1222, -1);                                  -- -1 = for the whole server
EXEC xp_readerrorlog 0, 1, NULL, NULL, NULL, NULL, N'desc';   -- read the error log, newest first
DBCC TRACEOFF (1222, -1);
```

-   It writes the same information as **text** into the SQL Server error log.
-   **XE is preferred today:** it's structured XML, can be queried, and is on by default via system_health.
-   Trace flag 1204 is an even older, shorter format.

## 6. Reading the deadlock graph

The graph has three parts. Most of the XML is `stackFrames` (internal memory addresses),
which you can ignore.

### 6.1 `victim-list`

```xml
<victim-list><victimProcess id="processd005604e8" /></victim-list>
```
Which process was killed. Match the `id` to the process list: **spid 69, session B**.

### 6.2 `process-list`: one entry per session

| Attribute | Session B (victim) | Session A (survivor) | Meaning |
|---|---|---|---|
| `spid` | 69 | 53 | Session number |
| `priority` | **-5** | 0 | DEADLOCK_PRIORITY (LOW = -5) |
| `logused` | 240 | 240 | Bytes of log written (the cost to roll back) |
| `waitresource` | `KEY: ... (8194443284a0)` | `KEY: ... (61a06abd401c)` | The row it was waiting for |
| `lockMode` | X | X | The lock it wanted |
| `waittime` | 1,078 ms | 59,462 ms | How long it had been waiting |
| `isolationlevel` | read committed (2) | read committed (2) | |
| `inputbuf` | `UPDATE ... + 50 WHERE Id = 1` | `UPDATE ... + 100 WHERE Id = 2` | The statement it was stuck on |

### 6.3 `resource-list`: one entry per locked thing

| keylock (row in `PK_Accounts`) | Owner (holds X) | Waiter (wants X) |
|---|---|---|
| Asha (8194443284a0) | A, spid 53 | B, spid 69 |
| Ravi (61a06abd401c) | B, spid 69 | A, spid 53 |

-   **`keylock`** = a lock on one row of an index (here the clustered primary key).
    Other types you may see: `pagelock`, `objectlock` (whole table), `ridlock` (a row in a heap).
-   **The rule for reading any graph:** for each resource, "*owner* holds it, *waiter* wants it".
    Then follow the arrows: **A holds Asha → B wants Asha → B holds Ravi → A wants Ravi → back to A.**
    That's the cycle.

### 6.4 Why B was the victim

Both had used the same log (240 bytes), so neither was cheaper to roll back. B had
`DEADLOCK_PRIORITY LOW` (-5), so SQL Server chose B. We set that on purpose, to make the
result predictable.

## 7. The repro, step by step

```
Step  Session A (spid 53)                          Session B (spid 69)
A1    BEGIN TRAN; UPDATE Asha -100   → X on Asha
B2                                                 DEADLOCK_PRIORITY LOW; BEGIN TRAN;
                                                   UPDATE Ravi -50       → X on Ravi
A3    UPDATE Ravi +100   → waits for B
B4                                                 UPDATE Asha +50       → waits for A
                                                   ⇒ cycle → about 1 s later: Msg 1205 (B is the victim)
      A3 finishes
A5    COMMIT  →  Asha 900, Ravi 2600 (only A's transfer)
B5                                                 SELECT @@TRANCOUNT → 0 (B was fully rolled back)
```

-   A's `waittime` was **59 seconds**: from A3 until B4 closed the circle. Waiting alone isn't
    a deadlock. The deadlock only exists once **both** are waiting for each other.
-   B's `waittime` was about **1 second**: the monitor found the cycle almost straight away.

## 8. The fix: consistent lock ordering

**Rule:** every transaction updates rows in the **same order**, **lowest Id first**, whatever
direction the money moves.

```
Step  Session A                                    Session B
A1    BEGIN TRAN; UPDATE Asha -100   → X on Asha
B2                                                 BEGIN TRAN; UPDATE Asha +50  → waits (blocking)
A3    UPDATE Ravi +100   → free, done at once
A4    COMMIT                                       → B2 finishes
B3                                                 UPDATE Ravi -50
B4                                                 COMMIT  →  Asha 950, Ravi 2550
```

-   **Only B changed:** it now credits Asha first, then debits Ravi. Same money movement,
    different statement order.
-   B2 **waited while holding nothing**, so no cycle was possible. It just queued behind A.
-   Both transfers succeeded, there was no Msg 1205, and `system_health` showed no new deadlock.

**Why it works (one line):** a deadlock needs a cycle; if every transaction locks rows in the
same order, the second one simply queues behind the first, so waiting is a line, never a circle.

**In real code:** sort the keys before updating them, for example in a stored procedure
`TransferMoney(@From, @To, @Amount)` that always updates `MIN(@From, @To)` first.

## 9. What I learned (practical points)

### 9.1 Other ways to prevent or reduce deadlocks

| Technique | How it helps |
|---|---|
| **Consistent lock ordering** | Removes the cycle (used here) |
| **Short transactions** | Locks are held for less time, so collisions are rarer. No user input inside a transaction |
| **Good indexes** | Seeks lock only the needed rows. Scans lock (or check) many rows and collide more |
| **`UPDLOCK` for read-then-update** | `SELECT ... WITH (UPDLOCK)` takes the "I will update" lock at read time. That prevents the classic deadlock where two sessions both read (S), then both try to update (X) |
| **Lowest isolation level that's correct** | SERIALIZABLE and REPEATABLE READ hold more locks for longer |
| **RCSI / SNAPSHOT** | Removes reader-vs-writer deadlocks (readers stop taking S locks). Doesn't help writer-vs-writer, like ours |
| **One statement instead of two** | `UPDATE ... SET Balance = CASE ... END WHERE Id IN (1, 2)` locks both rows in one statement, in index order |

### 9.2 Always have retry logic

Deadlocks can be **reduced**, not completely ruled out. Application code should:

1.  Catch error **1205**.
2.  Wait a short, random time (for example 50–200 ms).
3.  Retry the whole transaction a few times.
4.  Log it, so repeated deadlocks are noticed and fixed at the design level.

In .NET with EF Core: `options.UseSqlServer(conn, o => o.EnableRetryOnFailure())`.
SQL Server's execution strategy treats 1205 as a transient error.

### 9.3 DEADLOCK_PRIORITY

-   `SET DEADLOCK_PRIORITY LOW` = "pick me as the victim". Useful for background jobs that
    can safely retry, so user-facing requests win.
-   It doesn't **prevent** deadlocks. It only decides **who loses**.

### 9.4 Session habits (from Tasks 1 and 2)

-   **Highlight the whole step**, including the `SET` lines. Missing `SET DEADLOCK_PRIORITY LOW`
    changes who the victim is.
-   **After an error, check `SELECT @@TRANCOUNT;`.** The victim's transaction is gone (0),
    but other tabs may still have one open.
-   **Reset before each demo** (`00-reset.sql`).

## 10. Commands used

```powershell
git switch master; git pull; git switch -c day-9-task-2
docker ps                    # day8-piece2-sqlserver-1 must be running (same server as Task 1)
```

In the SQL Server extension:

```
01-xe-create-session.sql      create + start DeadlockCapture
00-reset.sql                  Asha 1000, Ravi 2500
02-deadlock-A / -B            A1, B2, A3, B4 (Msg 1205 in B), B5, A5
03-read-deadlock-graph.sql    the graph from DeadlockCapture and system_health, plus readable tables
00-reset.sql
04-fixed-A / -B               A1, B2 (waits), A3, A4, B3, B4
03-read-deadlock-graph.sql    no new deadlock
```

Cleanup (optional):

```sql
ALTER EVENT SESSION DeadlockCapture ON SERVER STATE = STOP;
DROP EVENT SESSION DeadlockCapture ON SERVER;
```

## 11. What would break this?

| If someone... | What happens | How to fix / avoid |
|---|---|---|
| Runs B4 before A3 | B4 just waits for A (a line), then A3 closes the circle. **A** may become the victim instead | Follow A1, B2, A3, B4 |
| Skips the `SET DEADLOCK_PRIORITY LOW` line in B2 | Equal priority and equal log, so either may be the victim | Highlight the whole step |
| Forgets `BEGIN TRAN` | Each UPDATE commits at once, so locks are released and there's no deadlock | Both updates must be inside one transaction |
| Reads the graph before creating the XE session | `DeadlockCapture` is empty | Use `system_health`, or create the session first |
| Restarts SQL Server | Ring buffer contents are lost | Use an `event_file` target to keep graphs |
| Changes only A's order in the fix | Still opposite orders, so still deadlocks | **All** code paths must use the same order |
| Adds a third code path that updates Ravi first | The deadlock comes back between that path and the others | Put the ordering rule in one shared procedure or method |
| Relies on DEADLOCK_PRIORITY as the "fix" | Deadlocks still happen; only the loser changes | Fix the order; use priority only to choose who retries |
| Has no retry logic in the app | Users see errors on every deadlock | Catch 1205, back off, retry |
| Turns on RCSI to "fix" this deadlock | No effect: both sessions are **writers** (X vs X) | Lock ordering, short transactions |

## 12. Quick questions to test myself

-   **Blocking vs deadlock?** Blocking is a line that ends when the holder commits.
    A deadlock is a circle that never ends until SQL Server kills a victim.
-   **What error does the victim get?** 1205, "chosen as the deadlock victim. Rerun the transaction."
-   **What happens to the victim's work?** Its whole transaction is rolled back (`@@TRANCOUNT` = 0).
-   **How is the victim chosen?** Lowest DEADLOCK_PRIORITY first, then the cheapest to roll back (least log).
-   **Why was B the victim here?** Same log used (240 bytes), but B had priority LOW (-5).
-   **The four conditions for a deadlock?** Mutual exclusion, hold and wait, no preemption,
    circular wait. Lock ordering removes circular wait.
-   **Two ways to capture the graph?** Extended Events (`xml_deadlock_report`,
    `system_health` already has it) or trace flag 1222 (the error log).
-   **The three parts of a deadlock graph?** victim-list, process-list, resource-list.
-   **How do you find the cycle in a graph?** For each resource, owner holds it and waiter wants it. Follow the arrows.
-   **What is a `keylock`?** A lock on one row of an index (here `PK_Accounts`).
-   **What exactly was the fix?** Both transactions update Asha (lower Id) first. B's statements were reordered.
-   **Why does it work?** Same order means no cycle, only queueing.
-   **Name three other ways to reduce deadlocks.** Short transactions, good indexes, UPDLOCK
    for read-then-update (also: retry logic, lower isolation, RCSI for reader-writer deadlocks).
-   **Does RCSI fix this deadlock?** No. It's writer vs writer, and RCSI only changes how readers behave.
