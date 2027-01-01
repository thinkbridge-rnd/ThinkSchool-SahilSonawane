# HookRelay: one-page design

**HookRelay delivers events between applications.** An app sends one event, such as `order.paid`. HookRelay sends it to
every subscriber, retries the ones that are down, and shows what failed so that a person can replay it.

**Example:** a shop receives a payment. The delivery company, the accounting app and the email app must all know, even if
one of them is down for 10 minutes.

> **Status:** design and empty solution structure only. No feature is implemented yet.

## 1. Bounded contexts

| Context | Job | Its words |
|---|---|---|
| **Deliveries** (core) | Accepts events, sends them, retries, keeps the history | Event, Delivery, Attempt, Replay |
| **Subscriptions** (supporting) | Knows who wants which events, and at which URL | Subscriber, Event type, Target URL |

Each context owns its data. Deliveries asks one question through `Subscriptions.Contracts`: *"who wants `order.paid`?"*
It never reads the Subscriptions tables.

## 2. Core aggregate: `Delivery`

One `Delivery` is **one event going to one subscriber**. With three subscribers there are three deliveries, so each one
succeeds or fails separately. It contains its list of `Attempt`s, and refers to the subscription only by ID.

```
Pending ──► Delivered
   │            ▲
   ▼            │
Retrying ───────┘
   │
   ▼
Failed ──(Replay)──► Pending
```

Rules the aggregate protects:

1. At most 5 attempts, with growing waits: 1 min, 5 min, 30 min, 2 h. After the fifth failure it is `Failed`.
2. A delivered message is never sent again.
3. Only a failed delivery can be replayed. It gets 5 new attempts and keeps its history.

## 3. Async flows

**A. Accept an event**

```
POST /events → save event + outbox row (one transaction) → 202 Accepted
Outbox relay → Service Bus → consumer → one Delivery per subscriber
```

The sender waits only for the save. A unique key on (event, subscriber) means that a repeated message creates no second
delivery.

**B. Send a delivery**

```
Worker → claim a due Delivery → POST to the subscriber → Delivered, or Retrying with the next time
```

- The worker claims a delivery by moving its next attempt time forward. A row version lets only one app copy succeed. If
  that copy crashes, the delivery becomes due again.
- Polly adds a timeout and a separate circuit breaker for each subscriber. The long waits between attempts belong to the
  aggregate, so they survive a restart.

**C. Replay:** a person replays a `Failed` delivery. It becomes `Pending`, and flow B sends it again.

**Delivery is at-least-once.** If a reply is lost, a subscriber can receive the same event twice. Every request carries the
delivery ID, so the subscriber can ignore duplicates. The order of events is not guaranteed.

## 4. Solution layout

```
capstone/
  HookRelay.slnx
  DESIGN.md
  src/
    HookRelay.Api/                  starts the app, endpoints
    Modules/
      Deliveries/
        Deliveries.Domain/          the aggregate and its rules; references nothing
        Deliveries.Application/     use cases
        Deliveries.Infrastructure/  EF Core, Service Bus, HTTP + Polly
      Subscriptions/
        Subscriptions/              the whole module in one project
        Subscriptions.Contracts/    the only part other modules may use
  tests/
    Deliveries.Domain.Tests/
```

```
HookRelay.Api ──► Deliveries.Infrastructure ──► Deliveries.Application ──► Deliveries.Domain
      │                                                   │
      └─────────► Subscriptions ──► Subscriptions.Contracts ◄┘
```

Project references enforce these rules, so breaking one does not compile unless someone adds a reference.

## 5. Main decisions

| Decision | Why |
|---|---|
| Modular monolith, not microservices | One developer and one deployment. If Deliveries must scale separately later, its border already exists |
| Separate layer projects only for Deliveries | It has the real rules. Subscriptions mostly saves and reads, so layers would add files but no value |
| One delivery per subscriber | One subscriber that is down does not affect the others |
| Retry state in the database, not only in Polly | The waits last up to 2 hours and must survive a restart |

## 6. Not decided or not included yet

- **Security:** signing the requests, and blocking target URLs that point to internal addresses. Both are needed before real use.
- **Later:** login, the Angular dashboard, and deleting old deliveries.
