# Day 9 Task 1: Isolation levels and the read anomalies

Two sessions reproduce a dirty read, a non-repeatable read and a phantom read.
Each anomaly is then repeated at the next isolation level up, to show the lowest
level that prevents it.

Built **code-first**: `Models/Account.cs` plus `Data/IsolationLabDbContext.cs`
(with `HasData` seed rows) and one EF Core migration create the table. The demos
run as two-session scripts in `sql/`, from two query tabs in the VS Code SQL Server
extension. Each query tab is its own session (`@@SPID`), using one saved connection.

## Setup

Uses the Day 8 SQL Server container, but its own database (`IsolationLab`),
so Day 8's `IndexLab` is not touched.

```powershell
docker compose -p day8-piece2 -f day-8\piece2\docker-compose.yml up -d
cd day-9\piece1
dotnet ef migrations add InitialCreate
dotnet ef database update
dotnet run          # shows the 5 seed accounts
```

## The table

| Id | Owner | Branch | Balance |
|---|---|---|---|
| 1 | Asha | Pune | 1000.00 |
| 2 | Ravi | Pune | 2500.00 |
| 3 | Meera | Mumbai | 1800.00 |
| 4 | Kiran | Mumbai | 3000.00 |
| 5 | Dev | Pune | 500.00 |

## Files

| File | What it does |
|---|---|
| `sql/00-reset.sql` | Puts the 5 rows back; run before each demo |
| `sql/01-dirty-read-A.sql` / `-B.sql` | Dirty read: READ UNCOMMITTED (happens), READ COMMITTED (prevented) |
| `sql/02-non-repeatable-read-A.sql` / `-B.sql` | Non-repeatable read: READ COMMITTED (happens), REPEATABLE READ (prevented) |
| `sql/03-phantom-read-A.sql` / `-B.sql` | Phantom read: REPEATABLE READ (happens), SERIALIZABLE (prevented) |
| `sql/04-lock-monitor.sql` | Third tab: who is waiting for whom, and which locks |

How to run a demo: open the A file and the B file in two tabs, then run one step at
a time (highlight it, Ctrl+Shift+E) in step order: A1, B2, A3, B4, ...

## Results

### 1. Dirty read

Scripts: `sql/01-dirty-read-A.sql`, `sql/01-dirty-read-B.sql`

| Step | Session A (writer) | Session B (reader) | B saw |
|---|---|---|---|
| A1 | `BEGIN TRAN; UPDATE Accounts SET Balance = 9999 WHERE Id = 1;` (not committed) | | |
| B2 | | `READ UNCOMMITTED; SELECT Balance ... WHERE Id = 1` | **9999.00** (dirty read) |
| A3 | `ROLLBACK;` | | |
| B4 | | `SELECT Balance ... WHERE Id = 1` | 1000.00 (the 9999.00 never existed) |
| A5 | `BEGIN TRAN; UPDATE ... SET Balance = 9999 WHERE Id = 1;` | | |
| B6 | | `READ COMMITTED; SELECT Balance ... WHERE Id = 1` | waits |
| A7 | `ROLLBACK;` | (B6 finishes) | **1000.00** (prevented) |

Lock monitor during B6: session 67 (B) waiting, blocked by session 53 (A),
`wait_type = LCK_M_S` (waiting for a shared lock) for 37 s. A held an exclusive lock
on row 1 in an open transaction (`open_transaction_count = 1`).

**Lowest level that prevents it: READ COMMITTED.**

Note: when this database was created, `is_read_committed_snapshot_on` was 1. It was set to 0
(`ALTER DATABASE IsolationLab SET READ_COMMITTED_SNAPSHOT OFF WITH ROLLBACK IMMEDIATE`)
so that READ COMMITTED uses locks. With it ON, B6 does not wait: it reads the last
committed version (1000.00) at once. The dirty read is prevented either way.

### 2. Non-repeatable read

Scripts: `sql/02-non-repeatable-read-A.sql`, `sql/02-non-repeatable-read-B.sql`

| Step | Session A (writer) | Session B (reader) | B saw |
|---|---|---|---|
| B1 | | `READ COMMITTED; BEGIN TRAN; SELECT Balance ... WHERE Id = 1` | 1000.00 |
| A2 | `UPDATE Accounts SET Balance = 1500 WHERE Id = 1;` (commits at once, not blocked) | | |
| B3 | | same `SELECT` again, same transaction; `COMMIT` | **1500.00** (non-repeatable read) |
| A4 | `UPDATE ... SET Balance = 1000 WHERE Id = 1;` (reset for part 2) | | |
| B5 | | `REPEATABLE READ; BEGIN TRAN; SELECT Balance ... WHERE Id = 1` | 1000.00 |
| A6 | `UPDATE ... SET Balance = 1500 WHERE Id = 1;` waits | | |
| B7 | | same `SELECT` again; `COMMIT` (A6 finishes now) | **1000.00** (prevented) |
| B8 | | `SELECT` after the transaction | 1500.00 |

Under READ COMMITTED, B's shared lock is released right after each read, so A can change
the row between B's two reads. Under REPEATABLE READ, B keeps its shared lock until COMMIT,
so A's UPDATE (which needs an exclusive lock) waits. B7 still reading 1000.00 and B8
reading 1500.00 shows A's change was applied only after B's transaction ended.

**Lowest level that prevents it: REPEATABLE READ.**

### 3. Phantom read

Scripts: `sql/03-phantom-read-A.sql`, `sql/03-phantom-read-B.sql`

| Step | Session A (writer) | Session B (reader) | B saw |
|---|---|---|---|
| B1 | | `REPEATABLE READ; BEGIN TRAN; SELECT ... WHERE Branch = 'Pune'` | 3 rows (Asha, Ravi, Dev) |
| A2 | `INSERT Accounts (Owner, Branch, Balance) VALUES ('Nisha', 'Pune', 1200);` (not blocked) | | |
| B3 | | same `SELECT` again, same transaction; `COMMIT` | **4 rows**, Nisha (Id 6) appeared (phantom read) |
| A4 | `DELETE ... WHERE Owner = 'Nisha';` (reset for part 2) | | |
| B5 | | `SERIALIZABLE; BEGIN TRAN; SELECT ... WHERE Branch = 'Pune'` | 3 rows |
| A6 | same `INSERT` waits | | |
| B7 | | same `SELECT` again; `COMMIT` (A6 finishes now) | **3 rows** (prevented) |
| B8 | | `SELECT` after the transaction | 4 rows, Nisha (Id 7) |

Lock monitor during A6: session 51 (A) waiting, blocked by session 53 (B, SERIALIZABLE,
1 open transaction), `wait_type = LCK_M_RIn_NL` (waiting for a range-insert lock) for 15 s.

REPEATABLE READ only locks rows that already existed when B read them, so a brand-new row
can still be inserted into the set. SERIALIZABLE also locks the key range B read, so the
INSERT waits. There is no index on Branch, so B's query reads the whole table and
SERIALIZABLE locks the whole range: even a new Mumbai account would have waited.

Nisha is Id 7 the second time because identity values are not reused after a delete.

**Lowest level that prevents it: SERIALIZABLE.**

## Anomaly -> lowest isolation level that prevents it

| Anomaly | Happens at | Lowest level that prevents it | How it prevents it (locking) |
|---|---|---|---|
| Dirty read | READ UNCOMMITTED | **READ COMMITTED** | Readers wait for uncommitted changes (shared lock vs exclusive lock) |
| Non-repeatable read | READ UNCOMMITTED, READ COMMITTED | **REPEATABLE READ** | Shared locks are kept until the transaction ends, so rows read cannot change |
| Phantom read | READ UNCOMMITTED, READ COMMITTED, REPEATABLE READ | **SERIALIZABLE** | Key-range locks, so no new row can enter the range that was read |

The price of each step up: more locks held for longer, so more sessions wait for each
other (and deadlocks become more likely). SQL Server's default is READ COMMITTED.
