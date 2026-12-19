# Day 12 Task 1: Read models + CQRS-lite — Learning Notes

## 1. The goal, and what I built

**Task:** split one feature into a **write model** (normalized, validated) and a **read model**
(denormalized, shaped for the screen). Separate command and query paths. No event sourcing.

**Feature:** collections.

| Path | What I built |
|---|---|
| **Command** (write) | `AddQuoteToCollectionCommand` + handler, behind `POST /api/collections/{id}/items` (contract unchanged) |
| **Query** (read) | `GetCollectionDetailsQuery` + `CollectionDetailsView` read model + handler, behind the new `GET /api/collections/{id}/details` |
| **Glue** | MediatR 12.5.0, one registration line in `Program.cs` |

**Result:** all existing tests green, all 7 Postman checks as expected.

## 2. Why this matters

- Writing and reading want different things: writing wants **safety** (rules), reading wants **speed and the right shape**.
- One model for both means the read side carries the write side's baggage (loading aggregates, sorting in C#).
- Splitting them lets each side be simple and be optimized on its own.

## 3. Key ideas, explained simply

### 3.1 Command vs query

| | Command | Query |
|---|---|---|
| Does | **Changes** data | **Reads** data |
| Returns | Little: OK / not found / invalid | The data |
| Side effects | Yes | **Never** |
| Example | "Add quote 7 to collection 3" | "Show me collection 3" |

**CQS** says a method is either one or the other. **CQRS** applies that to whole models and code paths.

### 3.2 Write model = the aggregate

- `Collection` protects its rules: valid quote id, **max 50 items**, **no duplicates**.
- The command handler **always** goes through `collection.AddItem(...)`, so no shortcut can break those rules.
- It is **normalized**: `CollectionItems` stores only `QuoteId` and `AddedAt`, not the quote's text.

### 3.3 Read model = a DTO shaped for one screen

```csharp
public sealed record CollectionDetailsView(int Id, string Name, int ItemCount, List<CollectionQuoteView> Quotes);
public sealed record CollectionQuoteView(int QuoteId, string Author, string Text, DateTime AddedAt);
```

- **Denormalized:** each item already carries the quote's author and text (from another table).
- No rules, no methods, never saved — so it can be any shape the page needs.
- Built with one **projection** (`Select`), `AsNoTracking`, join and sort **in SQL** (Day 10/11 lessons).
- The read handler uses the **DbContext directly**. Repositories exist to load and save the aggregate; reads don't need them.

### 3.4 CQRS-"lite"

- **Same database, same DbContext.** Only the code is split.
- Full CQRS might add a separate read database, updated by events. Event sourcing stores events instead of current state. **Neither is needed here.**

### 3.5 MediatR in 4 words: message → one handler

| Piece | Role |
|---|---|
| `record ...Command : IRequest<TResult>` | the message (what you want) |
| `class ...Handler : IRequestHandler<TCommand, TResult>` | the one class that does it |
| `ISender.Send(command, ct)` | what the endpoint calls |
| `AddMediatR(cfg => cfg.RegisterServicesFromAssembly(...))` | finds all handlers automatically |

- Handlers are **transient**, created inside the request scope, so they can safely use the scoped `AppDbContext`.
- **Licence:** MediatR 13+ is commercial (needs a key). **12.5.0** is the last Apache-2.0 version — pin it.

### 3.6 Thin endpoints

```csharp
var result = await sender.Send(new AddQuoteToCollectionCommand(id, request.QuoteId), ct);

return result.Status switch
{
    AddQuoteToCollectionStatus.Added              => Results.Ok(result.Collection),
    AddQuoteToCollectionStatus.CollectionNotFound => Results.NotFound("Collection not found."),
    AddQuoteToCollectionStatus.QuoteNotFound      => Results.NotFound("Quote not found."),
    ...
};
```

- The **handler** says *what happened* (a status enum). The **endpoint** decides *which HTTP code* that is.
- The handler knows nothing about HTTP, so it could be unit-tested or reused without a web request.

### 3.7 Keep the contract

- Same route, same status codes, same bodies as before. The existing integration tests proved it (Day 1 lesson).
- The old `GET /{id}/quotes` stays, so existing clients don't break. `/details` is new.

## 4. What got simpler (the exercise line)

| | Before | After |
|---|---|---|
| Read | Load the aggregate, 2 queries, dictionary + sort in C#, return full entities | **One projection**, sorted in SQL, only what the page shows |
| Write endpoint | 2 repositories, aggregate, try/catch, save — all inside an HTTP lambda | **Send a command, map the status** |

> **The read path no longer loads the write aggregate and re-sorts it in C#; it is one projection shaped for the screen — and the write handler now contains only the business rules.**

## 5. Trade-offs (interview!)

| Pro | Con |
|---|---|
| Each side is small and focused | **More files** (command, result, handler, query, view) |
| Reads can be optimized freely | **Indirection:** "Go to definition" on `Send` doesn't jump to the handler |
| Handlers are testable without HTTP | Overkill for simple CRUD where read and write shapes are the same |
| Rules can't be bypassed (always the aggregate) | MediatR licence change to watch |

**Alternative:** plain handler classes injected directly (no MediatR). Simpler to navigate; many teams prefer it.

## 6. Decisions I made, and why

- **Collections, not quotes:** quotes are written and read in almost the same shape (`Id, Author, Text`), so the split would show little. Collections clearly differ (join + flatten).
- **No auth added:** collections have no login today (known Day 5 gap). Adding it would change the contract.
  Where it belongs later: the **command handler** — compare the token's user with `collection.OwnerId`.
- **No new tests:** the existing integration tests already cover the command's contract (200 / 404 / 400). Checked the new read endpoint with Postman.

## 7. Mistakes and gotchas

- **API wouldn't start:** "server was not found" → the local SQL Server container was stopped.
  `docker compose up -d sqlserver`, wait ~20 s. (Tests still passed, because they start their own container.)
- **A 500 on add-item** while testing in Postman — most likely a wrong body (placeholder text instead of a number).
  The real error is always in the **API terminal**; the 500 response hides details on purpose.
- Posting to the demo collection (already 50 items) should give **400**, not 200 — use a fresh collection for the happy path.

## 8. Interview questions to practise

1. What is the difference between a command and a query? Between CQS and CQRS?
2. What makes a read model "denormalized"? Why is that OK for reads but not for writes?
3. Why does the read handler use the DbContext directly instead of the repository?
4. What does MediatR do? What are `IRequest`, `IRequestHandler`, `ISender`?
5. Why return a status enum from the handler instead of `IResult`?
6. What is "CQRS-lite" compared with full CQRS and event sourcing?
7. When is CQRS overkill?
8. Where would you add an ownership check, and why there?

## 9. One-line summary

**Write through the aggregate (rules), read through a projection (shape): the command handler holds only business rules, the query is one SQL query shaped for the screen.**
