# Day 9 -- Task 1: Isolation levels and the read anomalies

## 1. What was the goal?

When two sessions use the same data at the same time, one session's **reading** can be
disturbed by another session's **writing**. There are three classic ways this goes wrong
(the **read anomalies**). The task:

1.  Open **two sessions**.
2.  Reproduce a **dirty read**, a **non-repeatable read** and a **phantom read**.
3.  Show which **isolation level** prevents each one, going up from
    READ UNCOMMITTED to SERIALIZABLE.

To hand in: the two-session scripts for each anomaly, plus a table of
**anomaly → lowest isolation level that prevents it**.

**Result:**

| Anomaly | Reproduced at | Lowest level that prevents it |
|---|---|---|
| Dirty read | READ UNCOMMITTED: B saw 9999.00 that was later rolled back | **READ COMMITTED** |
| Non-repeatable read | READ COMMITTED: 1000 → 1500 inside one transaction | **REPEATABLE READ** |
| Phantom read | REPEATABLE READ: 3 → 4 Pune rows inside one transaction | **SERIALIZABLE** |

Code and results: [`day-9/piece1/README.md`](../../piece1/README.md).

## 2. Why this matters, in one line each

-   **Every app with more than one user has concurrent sessions.** The isolation level
    decides what each one can see of the others' unfinished work.
-   **It's a trade-off.** Stricter levels prevent more anomalies, but hold more locks for
    longer, so sessions wait for each other more (and deadlock more).
-   **The default is READ COMMITTED.** It prevents dirty reads only. Knowing what it
    does *not* prevent is the important part.

## 3. Key ideas, simply

### 3.1 Transaction

A group of steps that succeed or fail **together**.

```sql
BEGIN TRAN;      -- start
UPDATE ...;      -- done, but not final yet ("uncommitted")
COMMIT;          -- make it final      (ROLLBACK = cancel all of it)
```

Without `BEGIN TRAN`, each statement is its own transaction and commits at once
(**autocommit**). That's why the writer's single `UPDATE` or `INSERT` in the demos
committed immediately.

### 3.2 Session

One live connection to SQL Server, with its own number (`@@SPID`).

-   **One saved connection profile in VS Code, many sessions:** each query tab is its own session.
-   Tabs A and B showed different numbers (52 and 53), which proved they were separate.
-   You need **two tabs**: while a tab is waiting, it can't run anything else.

### 3.3 Locks

| Lock | Meaning | Conflicts with |
|---|---|---|
| **S** (Shared) | "I'm reading this" | X |
| **X** (Exclusive) | "I'm changing this" | S and X |
| **RangeS-S** | SERIALIZABLE: "nobody may add rows into the range I read" | inserts into that range |
| IS / IX | Intent locks on the table/page, saying "there are row locks below" | (bookkeeping) |

If a session needs a lock that conflicts with one another session holds, it **waits**.
In VS Code, the query just keeps running. **That waiting is the visible proof that an
isolation level is protecting you.**

### 3.4 The three anomalies

| Anomaly | What happens | Changed or new? |
|---|---|---|
| **Dirty read** | B reads A's change **before A commits**. A then rolls back, so B used a value that never existed | uncommitted change |
| **Non-repeatable read** | B reads a row, A **changes** it and commits, B reads the **same row** again and gets a different value, in one transaction | an existing row **changed** |
| **Phantom read** | B reads a **set** of rows, A **inserts** a new matching row and commits, B reads the set again and there's an extra row | a **new** row appeared |

### 3.5 The four isolation levels (locking)

| Level | What reads do | Dirty | Non-repeatable | Phantom |
|---|---|---|---|---|
| READ UNCOMMITTED | Take **no** shared locks and ignore others' locks | ❌ | ❌ | ❌ |
| READ COMMITTED (default) | Take a shared lock, **release it right after the read** | ✅ | ❌ | ❌ |
| REPEATABLE READ | Keep shared locks **until the transaction ends** | ✅ | ✅ | ❌ |
| SERIALIZABLE | Also lock the **key range** that was read | ✅ | ✅ | ✅ |

```sql
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;   -- applies to this session until changed
```

## 4. Setup: code-first, one small table

```csharp
public class Account
{
    public int Id { get; set; }          // primary key: UPDATE ... WHERE Id = 1 locks one row
    public string Owner { get; set; }
    public string Branch { get; set; }   // the "set" for the phantom read
    public decimal Balance { get; set; } // the value changed for dirty / non-repeatable
}
```

-   **Only 5 rows.** This task is about **timing between sessions**, not performance.
    Small data makes every result easy to read.
-   **`HasData` seed data:** the 5 accounts are part of the model, so the
    `InitialCreate` migration creates the table **and** inserts them.
-   **`HasPrecision(18, 2)`** for money. Without it, EF warns that decimals may be truncated.
-   **The same SQL Server as Day 8, but a new database** (`IsolationLab`). Day 8's
    `IndexLab` isn't touched, and database settings (like RCSI) stay separate.
-   **`00-reset.sql`** restores the 5 rows and reseeds the identity before each demo.

## 5. How the demos were run

-   Each anomaly has an **A** script (the writer) and a **B** script (the reader), each in its own tab.
-   The steps are numbered across both files (A1, B2, A3...). Highlight one step and run it (Ctrl+Shift+E).
-   Each demo has two parts:
    -   **Part 1:** a low level, where the anomaly **happens**.
    -   **Part 2:** the next level up, where the anomaly is **prevented** (and someone waits).
-   A third tab, `04-lock-monitor.sql`, run **while a session was waiting**, showed who was
    blocked by whom (`blocking_session_id`), the `wait_type`, and the locks held.

## 6. The three demos, piece by piece

### 6.1 Dirty read (READ UNCOMMITTED → READ COMMITTED)

```
Step  Session A (writer)                         Session B (reader)                 B saw
A1    BEGIN TRAN; UPDATE ... Balance = 9999
B2                                               READ UNCOMMITTED; SELECT           9999.00  ❌ dirty
A3    ROLLBACK;
B4                                               SELECT                             1000.00
A5    BEGIN TRAN; UPDATE ... Balance = 9999
B6                                               READ COMMITTED; SELECT             (waits)
A7    ROLLBACK;                                  → finishes                         1000.00  ✅
```

-   **At READ UNCOMMITTED** B ignored A's exclusive lock and read 9999.00, a value
    that was rolled back a moment later.
-   **At READ COMMITTED** B needed a shared lock on Asha's row, but A held an
    exclusive lock, so B waited.
-   **Lock monitor:** B blocked by A, `wait_type = LCK_M_S` (waiting for a shared lock), for 37 seconds.
-   **`WITH (NOLOCK)`** on a table = READ UNCOMMITTED for that table. It's common in old
    code "for speed", and it allows dirty reads.

### 6.2 Non-repeatable read (READ COMMITTED → REPEATABLE READ)

```
Step  Session A (writer)                         Session B (reader)                 B saw
B1                                               READ COMMITTED; BEGIN TRAN; SELECT 1000.00
A2    UPDATE ... Balance = 1500  (not blocked)
B3                                               SELECT; COMMIT                     1500.00  ❌ changed
A4    UPDATE ... Balance = 1000  (reset)
B5                                               REPEATABLE READ; BEGIN TRAN; SELECT 1000.00
A6    UPDATE ... Balance = 1500  (waits)
B7                                               SELECT; COMMIT  → A6 finishes      1000.00  ✅
B8                                               SELECT                             1500.00
```

-   **At READ COMMITTED** B's shared lock was released right after its read, so A could
    update the row in between B's two reads.
-   **At REPEATABLE READ** B kept its shared lock until COMMIT. A's UPDATE needs an
    exclusive lock, so **A** waited. Here **the writer waited for the reader**.
-   **The proof without the lock monitor:** B7 = 1000 and B8 = 1500. If A had not
    waited, B7 would already have shown 1500.

### 6.3 Phantom read (REPEATABLE READ → SERIALIZABLE)

```
Step  Session A (writer)                         Session B (reader)                 B saw
B1                                               REPEATABLE READ; BEGIN TRAN;       3 rows
                                                 SELECT ... WHERE Branch = 'Pune'
A2    INSERT Nisha, Pune  (not blocked)
B3                                               SELECT; COMMIT                     4 rows  ❌ phantom
A4    DELETE Nisha  (reset)
B5                                               SERIALIZABLE; BEGIN TRAN; SELECT   3 rows
A6    INSERT Nisha, Pune  (waits)
B7                                               SELECT; COMMIT  → A6 finishes      3 rows  ✅
B8                                               SELECT                             4 rows (Nisha, Id 7)
```

-   **At REPEATABLE READ** B locked the rows that **existed**. Nisha was a **new** row,
    so nothing stopped the insert.
-   **At SERIALIZABLE** B locked the **range** it read (RangeS-S), so the insert
    waited.
-   **Lock monitor:** A blocked by B, `wait_type = LCK_M_RIn_NL` (waiting for a
    range-insert lock), for 15 seconds.
-   **No index on Branch:** B's query read the whole table, so SERIALIZABLE locked the
    **whole** range. Even a Mumbai insert would have waited. An index on Branch would
    let it lock only the Pune range. That's another reason indexes matter for concurrency.
-   **Nisha was Id 6, then Id 7:** identity values are **not reused** after a delete.

## 7. What I learned (practical points)

### 7.1 RCSI: the surprise at the start

-   The new database had **`is_read_committed_snapshot_on = 1`**. In that mode (**RCSI**),
    READ COMMITTED doesn't wait for writers. It reads the **last committed version** of the
    row from a version store.
-   It still prevents dirty reads, but **without blocking**, so the demo wouldn't
    have shown any waiting.
-   It was turned off for the lab:

```sql
USE master;
ALTER DATABASE IsolationLab SET READ_COMMITTED_SNAPSHOT OFF WITH ROLLBACK IMMEDIATE;
```

-   `WITH ROLLBACK IMMEDIATE` disconnects other sessions on that database (rolling back
    their open work), because this setting can only change when no one else is using it.
-   **Lesson:** "READ COMMITTED" behaves differently depending on this setting.
    Azure SQL Database turns RCSI on by default. Check
    `sys.databases.is_read_committed_snapshot_on` before assuming how it will behave.

### 7.2 SNAPSHOT isolation (the version-based alternative)

-   `SET TRANSACTION ISOLATION LEVEL SNAPSHOT` (after
    `ALTER DATABASE ... SET ALLOW_SNAPSHOT_ISOLATION ON`).
-   The whole transaction reads a **photo** of the data as it was when the transaction started.
-   It prevents all three anomalies **without readers and writers blocking each other**.
-   **Price:** the version store uses tempdb space. If two transactions update the same
    row, the second fails with an **update conflict** and must retry.

### 7.3 Reading the lock monitor

| Column | Meaning |
|---|---|
| `blocking_session_id` | The session holding the lock I need |
| `wait_type = LCK_M_S` | Waiting for a shared (read) lock |
| `wait_type = LCK_M_X` | Waiting for an exclusive (write) lock |
| `wait_type = LCK_M_RIn_NL` | Waiting to insert into a range that is locked (SERIALIZABLE) |
| `open_transaction_count` | How many transactions the session has open |
| `request_status = WAIT` (in `sys.dm_tran_locks`) | This lock request isn't granted yet |

**Timing matters:** the monitor shows the situation **at the moment it runs**. In the
non-repeatable demo it was run after B's COMMIT, so it showed nothing blocked.

### 7.4 Session habits

1.  **The isolation level sticks to the session.** `SET TRANSACTION ISOLATION LEVEL`
    lasts until changed. The B scripts set it back to READ COMMITTED at the end.
2.  **Never leave a transaction open.** If something seems stuck, run
    `SELECT @@TRANCOUNT;` in each tab, then `COMMIT;` or `ROLLBACK;`.
3.  **Only one tab at a time is "the waiter".** Switch to the other tab and run its
    COMMIT or ROLLBACK to release it.
4.  **Keep transactions short in real code.** Every lock is held until COMMIT, and
    the longer it's held, the more other sessions wait.

### 7.5 Choosing a level in real apps

| Need | Choice |
|---|---|
| Most OLTP work | READ COMMITTED (ideally with RCSI, so readers don't block writers) |
| Reports that must be consistent from start to end | SNAPSHOT |
| "Check then act" logic, like "if no booking exists for this seat, insert one" | SERIALIZABLE (or an UPDLOCK/HOLDLOCK hint), or a unique constraint |
| Read data that is allowed to be slightly wrong | READ UNCOMMITTED / NOLOCK, only if you truly accept dirty reads |

## 8. Commands used

```powershell
git switch master; git pull; git switch -c day-9-task-1

docker compose -p day8-piece2 -f day-8\piece2\docker-compose.yml up -d     # same SQL Server as Day 8

cd day-9\piece1
dotnet build
dotnet ef migrations add InitialCreate      # table + 5 seed rows (HasData)
dotnet ef database update                   # creates the IsolationLab database
dotnet run                                  # shows the 5 accounts
```

In the SQL Server extension:

```sql
USE master;
ALTER DATABASE IsolationLab SET READ_COMMITTED_SNAPSHOT OFF WITH ROLLBACK IMMEDIATE;
```

Then for each anomaly:
1.  Run `00-reset.sql`.
2.  Open the A and B scripts in two tabs, and run their steps in order.
3.  Run `04-lock-monitor.sql` in a third tab while one tab waits.

## 9. What would break this?

| If someone... | What happens | How to fix / avoid |
|---|---|---|
| Runs both sessions in **one** tab | No concurrency, and the tab freezes the first time it waits | Two tabs = two sessions |
| Leaves RCSI **on** | Dirty-read Part 2 doesn't wait (reads the old version) | Check `is_read_committed_snapshot_on`; turn it off for a locking demo |
| Forgets `BEGIN TRAN` in B | Each SELECT is its own transaction, so locks are released and nothing is "repeatable" | The reader's two reads must be inside one transaction |
| Forgets `BEGIN TRAN` in A (dirty read) | A's update commits at once, so there's nothing "dirty" to read | The writer must keep the change uncommitted |
| Runs the steps out of order | Wrong results, or a tab waits forever | Follow A1, B2, A3...; ROLLBACK in both tabs and reset if lost |
| Leaves a transaction open | Later scripts (and `00-reset.sql`) wait | `SELECT @@TRANCOUNT;` then `ROLLBACK;` |
| Runs the lock monitor after the COMMIT | It shows nothing blocked | Run it while a tab is still waiting |
| Expects REPEATABLE READ to stop phantoms | It doesn't, because it only locks existing rows | SERIALIZABLE (or SNAPSHOT) |
| Uses SERIALIZABLE everywhere "to be safe" | Many sessions waiting, plus more deadlocks | Use the lowest level the logic needs |
| Uses `WITH (NOLOCK)` "for speed" | Dirty reads (and occasionally rows read twice or missed) | Use RCSI/SNAPSHOT instead |

## 10. Quick questions to test myself

-   **What is a transaction?** Steps that succeed or fail together (BEGIN TRAN ... COMMIT/ROLLBACK).
-   **What is a session, and how did I get two?** One live connection (`@@SPID`). Two query tabs
    on one saved connection.
-   **Dirty read vs non-repeatable read?** Dirty = reading uncommitted data.
    Non-repeatable = committed data changed between two reads in one transaction.
-   **Non-repeatable vs phantom?** Non-repeatable = an existing row changed.
    Phantom = a new row appeared in the set.
-   **Lowest level preventing each?** Dirty → READ COMMITTED. Non-repeatable → REPEATABLE READ.
    Phantom → SERIALIZABLE.
-   **How does REPEATABLE READ stop non-repeatable reads?** It keeps shared locks until COMMIT,
    so writers wait.
-   **Why doesn't REPEATABLE READ stop phantoms?** It locks rows, not ranges, so new rows can be inserted.
-   **What does SERIALIZABLE add?** Key-range locks (RangeS-S) over what was read.
-   **What does `LCK_M_S` mean? `LCK_M_RIn_NL`?** Waiting for a shared lock.
    Waiting to insert into a locked range.
-   **What is RCSI, and why was it turned off?** READ COMMITTED using row versions instead of
    locks. Readers don't wait, so the demo couldn't show the blocking.
-   **SNAPSHOT vs SERIALIZABLE?** Both prevent all three anomalies. SNAPSHOT uses versions
    (no blocking, but update conflicts). SERIALIZABLE uses locks (blocking).
-   **What is the default level in SQL Server?** READ COMMITTED.
-   **What does `WITH (NOLOCK)` really do?** Reads that table at READ UNCOMMITTED, so dirty reads are possible.
-   **Why was Nisha Id 7 the second time?** Identity values aren't reused after a delete.
