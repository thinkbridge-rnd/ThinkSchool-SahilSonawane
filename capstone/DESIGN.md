# HookRelay: one-page design

**HookRelay passes a message from one app to many other apps, and keeps trying if one of them is down.**

> **Status:** design and empty projects only. No feature is built yet.

## 1. The problem, with an example

A customer pays in an online shop. Three other apps must know:

| App | Why |
|---|---|
| Delivery company | To ship the order |
| Accounting app | To record the payment |
| Email app | To thank the customer |

If the delivery company's app is down at that moment, the message could be lost and the order would never ship.

With HookRelay, the shop sends **one** message, `order.paid`. HookRelay sends it to all three apps. If one is down, it
tries again later. If it still fails, a person can see it and press **Replay**.

## 2. Two parts (bounded contexts)

| Part | Its job | Example |
|---|---|---|
| **Subscriptions** | Remembers who wants which message | "The delivery company wants `order.paid` at this URL" |
| **Deliveries** (the core) | Sends the messages and retries | "Sent to accounting. Delivery company is down, try again in 1 minute" |

Each part has its own data. Deliveries only asks Subscriptions: *"who wants `order.paid`?"*

## 3. The main object (core aggregate): `Delivery`

One `Delivery` means **one message going to one app**. In our example there are three, so if the email app is down, the
other two still get their message.

| Status | Meaning | What can happen next |
|---|---|---|
| `Pending` | Waiting to be sent | `Delivered` or `Retrying` |
| `Retrying` | Failed, will try again | `Delivered`, or `Failed` after 5 attempts |
| `Delivered` | The app received it | Nothing, it is finished |
| `Failed` | All 5 attempts failed | `Pending`, if a person presses Replay |

Its rules:

1. **At most 5 attempts.** The waits between them grow: 1 minute, 5 minutes, 30 minutes, 2 hours.
2. **A delivered message is never sent again.**
3. **Only a failed message can be replayed.** It then gets 5 new attempts.

All changes go through the `Delivery` object, so no other code can skip these rules.

## 4. What happens in the background (async flows)

**Flow A: the shop sends a message**

1. The shop calls `POST /events` with `order.paid`.
2. HookRelay saves it and replies immediately. The shop does not wait for the three apps.
3. In the background, HookRelay finds who wants it and creates three deliveries.

The message and a "to do" note (the outbox) are saved together, so a crash cannot lose the message. Azure Service Bus
carries it to the background worker.

**Flow B: HookRelay delivers it**

1. A worker takes a delivery that is ready to send.
2. It calls the app's URL.
3. If the app answers, the delivery is `Delivered`. If not, it is `Retrying`, and the next time is saved.

**Flow C: a person replays a failed message.** It becomes `Pending`, and flow B sends it again.

### What can go wrong?

| Problem | What we do |
|---|---|
| HookRelay restarts during a 2-hour wait | The next time is saved in the database, so nothing is forgotten |
| Two copies of HookRelay take the same delivery | The database lets only one of them claim it |
| An app is very slow | Polly stops waiting after a time limit |
| An app gets the same message twice | Every message has a delivery ID, so the app can ignore the second one |

## 5. Folder structure

```
capstone/
  HookRelay.slnx
  src/
    HookRelay.Api/                  starts the app, has the endpoints
    Modules/
      Deliveries/
        Deliveries.Domain/          the Delivery object and its rules
        Deliveries.Application/     actions, such as "send" and "replay"
        Deliveries.Infrastructure/  database, Service Bus and HTTP calls
      Subscriptions/
        Subscriptions/              the whole Subscriptions part
        Subscriptions.Contracts/    the only piece Deliveries may use
  tests/
    Deliveries.Domain.Tests/        tests for the rules
```

- **`Deliveries.Domain` uses no other project.** The rules can be tested without a database or a network.
- **Only Deliveries is split into layers,** because it has the real rules. Subscriptions mostly saves and reads data.

## 6. Why one app and not microservices?

This is a **modular monolith**: one app, divided inside into clear parts. One developer can build, run and deploy it
easily. If Deliveries gets too busy later, its clear border makes it easier to move into its own app.

## 7. Later

- **Needed before real use:** login, signed messages, and blocking URLs that point to internal systems.
- **Also planned:** an Angular dashboard to see deliveries and press Replay.
