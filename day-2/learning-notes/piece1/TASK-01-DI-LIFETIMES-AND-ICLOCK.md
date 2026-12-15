# Day 2 – Task 1: Dependency Injection Lifetimes and IClock

## 1. What is Dependency Injection (DI)?

Dependency Injection is a design technique in which a class receives the objects it depends on instead of creating those objects itself.

### Without DI

```csharp
public class QuoteService
{
    public void GetQuotes()
    {
        var repository = new QuoteRepository();
    }
}
```

Problems:
- The class creates its own dependency.
- It is tightly coupled to `QuoteRepository`.
- Replacing the repository for testing becomes difficult.

### With DI

```csharp
public class QuoteService
{
    private readonly IQuoteRepository _repository;

    public QuoteService(IQuoteRepository repository)
    {
        _repository = repository;
    }
}
```

Benefits:
- Loose coupling.
- Easier unit testing.
- Easier to replace implementations.
- Better separation of responsibilities.

**Interview definition:** Dependency Injection is a technique where dependencies are provided to a class from outside rather than being created inside the class.

---

## 2. Three DI Lifetimes in .NET

.NET provides three main service lifetimes.

### A. Transient

Registration:

```csharp
services.AddTransient<IQuoteValidator, QuoteValidator>();
```

Meaning:
- A new instance is created each time the service is resolved.
- Suitable for lightweight services.
- Commonly used for stateless services.

Example:

```csharp
public class QuoteValidator : IQuoteValidator
{
    public Dictionary<string, string[]> Validate(
        CreateQuoteRequest request)
    {
        // Validation logic
    }
}
```

We used Transient for `QuoteValidator`.

Why?
- It performs validation.
- It does not store application state.
- It is lightweight.

Note: A stateless validator could also safely be Singleton. Transient is a valid choice for this exercise, not a strict requirement.

### B. Scoped

Registration:

```csharp
services.AddScoped<IQuoteRepository, QuoteRepository>();

services.AddScoped<ICollectionRepository, CollectionRepository>();
```

Meaning:
- One instance per DI scope.
- In ASP.NET Core, each HTTP request normally has its own scope.
- Services resolved within the same request scope share the same scoped instance.

We also use:

```csharp
services.AddDbContext<AppDbContext>(options =>
    options.UseSqlite(connectionString));
```

`AddDbContext` registers `AppDbContext` as Scoped by default.

Why Scoped?
- Repositories use `AppDbContext`.
- A database context should not be shared across unrelated requests.
- It supports request-level database operations and change tracking.

### C. Singleton

Registration:

```csharp
services.AddSingleton<IClock, SystemClock>();
```

Meaning:
- One instance is created and reused for the lifetime of the application.
- Suitable for shared services that are safe to use concurrently.
- Avoid storing request-specific or mutable shared state in singletons.

We used Singleton for `IClock`.

Why?
- The system clock has no request-specific state.
- It can safely be shared between requests.

### Quick comparison

| Lifetime | Instance creation | Example |
|---|---|---|
| Transient | Every resolution | QuoteValidator |
| Scoped | Once per scope | AppDbContext |
| Singleton | Once per application container | SystemClock |

Important: Never inject a Scoped service directly into a Singleton. For example, a Singleton must not hold an `AppDbContext` dependency.

---

## 3. What is Constructor Injection?

Constructor Injection means providing dependencies through a class constructor.

Example:

```csharp
public class QuoteRepository : IQuoteRepository
{
    private readonly AppDbContext _dbContext;

    public QuoteRepository(AppDbContext dbContext)
    {
        _dbContext = dbContext;
    }
}
```

The DI container creates the repository and supplies its required `AppDbContext`.

Benefits:
- Dependencies are explicit.
- Classes are easier to test.
- Code is easier to maintain.
- Avoids manually creating dependencies with `new`.

In our Minimal API, dependencies are also injected into endpoint handler parameters:

```csharp
group.MapPost("/", async (
    CreateQuoteRequest request,
    IQuoteRepository repository,
    IQuoteValidator validator,
    ILogger<Program> logger,
    CancellationToken cancellationToken) =>
{
    // Endpoint logic
});
```

---

## 4. What is IClock and Why Do We Need It?

Previously, our domain model directly accessed system time:

```csharp
_items.Add(new CollectionItem(
    quoteId,
    DateTime.UtcNow));
```

Problem:
- The domain model depends directly on the system clock.
- Tests cannot easily control the timestamp.
- Results can vary depending on when the test runs.

We introduced an abstraction called `IClock`.

### IClock interface

File: `Abstractions/IClock.cs`

```csharp
namespace QuotesApi.Abstractions;

public interface IClock
{
    DateTimeOffset UtcNow { get; }
}
```

It defines a contract for retrieving UTC time.

### Production implementation

File: `Services/SystemClock.cs`

```csharp
using QuotesApi.Abstractions;

namespace QuotesApi.Services;

public class SystemClock : IClock
{
    public DateTimeOffset UtcNow => DateTimeOffset.UtcNow;
}
```

This implementation returns the actual current UTC time.

### DI registration

File: `Extensions/InfrastructureExtensions.cs`

```csharp
services.AddSingleton<IClock, SystemClock>();
```

Now the application can inject `IClock` wherever it needs the current time.

---

## 5. How We Changed the Collection Model

Previously:

```csharp
public void AddItem(int quoteId)
{
    // Business validations

    _items.Add(new CollectionItem(
        quoteId,
        DateTime.UtcNow));
}
```

Updated:

```csharp
public void AddItem(int quoteId, DateTime addedAt)
{
    // Business validations

    _items.Add(new CollectionItem(quoteId, addedAt));
}
```

Why did we change this?

The domain model should not decide where the current time comes from.

Instead, it receives the timestamp as an argument.

The endpoint obtains the timestamp from the injected clock:

```csharp
collection.AddItem(
    request.QuoteId,
    clock.UtcNow.UtcDateTime);
```

This separates time retrieval from the collection's business logic.

---

## 6. What is FakeClock?

A FakeClock is a test implementation of the IClock interface.

Instead of returning the actual system time, it always returns a fixed timestamp.

File: `QuotesApi.Tests/FakeClock.cs`

```csharp
using QuotesApi.Abstractions;

namespace QuotesApi.Tests;

public sealed class FakeClock(DateTimeOffset utcNow) : IClock
{
    public DateTimeOffset UtcNow { get; } = utcNow;
}
```

Example:

```csharp
var clock = new FakeClock(
    new DateTimeOffset(
        2026, 12, 8, 10, 0, 0, TimeSpan.Zero));
```

Every access to `clock.UtcNow` returns the same fixed timestamp.

### Why is FakeClock useful?

- Tests become predictable.
- Tests do not depend on actual system time.
- We can test specific dates and times.
- We can reproduce time-related bugs more easily.

This is called deterministic testing.

---

## 7. Our xUnit Test

File: `QuotesApi.Tests/UnitTest1.cs`

```csharp
using QuotesApi.Models;

namespace QuotesApi.Tests;

public class CollectionTests
{
    [Fact]
    public void AddItem_UsesTimeProvidedByFakeClock()
    {
        // Arrange
        var fixedTime = new DateTimeOffset(
            2026, 12, 8, 10, 0, 0, TimeSpan.Zero);

        var clock = new FakeClock(fixedTime);

        var collection = new Collection("My Favorites", 1);

        // Act
        collection.AddItem(10, clock.UtcNow.UtcDateTime);

        // Assert
        var addedItem = Assert.Single(collection.Items);

        Assert.Equal(fixedTime.UtcDateTime, addedItem.AddedAt);
    }
}
```

### Understand Arrange – Act – Assert

**Arrange:**
- Create a fixed timestamp.
- Create FakeClock.
- Create a collection.

**Act:**
- Add an item using the timestamp supplied by FakeClock.

**Assert:**
- Verify the collection contains exactly one item.
- Verify the item's timestamp matches the expected timestamp.

### Test execution command

Run from the `piece1` folder:

```powershell
dotnet test .\QuotesApi.Tests\QuotesApi.Tests.csproj
```

Result:

```text
Test summary:
total: 1
failed: 0
succeeded: 1
skipped: 0
```

Our test passed.

Important: This is a unit test of the collection's timestamp handling using FakeClock. It does not directly test the endpoint or DI registration.

---

## 8. Final DI Registration in Our Project

File: `Extensions/InfrastructureExtensions.cs`

```csharp
services.AddDbContext<AppDbContext>(options =>
    options.UseSqlite(connectionString));

services.AddSingleton<IClock, SystemClock>();

services.AddTransient<IQuoteValidator, QuoteValidator>();

services.AddScoped<IQuoteRepository, QuoteRepository>();

services.AddScoped<ICollectionRepository, CollectionRepository>();
```

We now demonstrate all three DI lifetimes in the Quotes API.

---

## 9. Important Interview Questions

### Q1. What is Dependency Injection?

Dependency Injection is a design technique in which dependencies are supplied to a class from outside rather than being created inside it.

### Q2. What are the three DI lifetimes in .NET?

- Transient: A new instance for every resolution.
- Scoped: One instance per scope, normally an HTTP request in ASP.NET Core.
- Singleton: One instance for the lifetime of the application container.

### Q3. What is the difference between Scoped and Singleton?

Scoped creates one instance per scope. Singleton creates one shared instance for the lifetime of the application container.

### Q4. Why should DbContext generally be Scoped?

DbContext maintains change-tracking state and is not thread-safe. Scoped lifetime provides a separate context for each request.

### Q5. What happens if a Singleton depends on a Scoped service?

This creates a lifetime mismatch. The Singleton can hold the same scoped dependency for much longer than the intended scope, causing incorrect state sharing and potential bugs. Scope validation can detect this in common configurations.

### Q6. What is constructor injection?

It is a technique where dependencies are provided through a class constructor instead of being created manually inside the class.

### Q7. Why did we introduce IClock?

To remove direct dependency on the system clock and make time-dependent logic easier to test.

### Q8. What is FakeClock?

FakeClock is a test implementation of IClock that returns a fixed timestamp instead of the actual current time.

### Q9. What is deterministic testing?

A deterministic test produces the same expected result when run repeatedly under the same conditions.

### Q10. Why do we use interfaces in DI?

Interfaces define contracts and allow implementations to be replaced without changing the code that depends on those contracts.

---

## 10. Explain This Task in an Interview

"In this task, I worked with Dependency Injection lifetimes in ASP.NET Core.

I implemented a Singleton IClock abstraction with a SystemClock production implementation, a Transient QuoteValidator service, and kept the repositories and Entity Framework DbContext Scoped.

I also refactored the collection model so that it receives the timestamp instead of directly accessing DateTime.UtcNow.

Finally, I created a FakeClock implementation and wrote an xUnit test to verify that collection items receive the expected timestamp. This made the time-dependent behavior predictable and easier to test."

---

## 11. Revision Checklist

- [ ] Understand Dependency Injection.
- [ ] Understand Transient, Scoped, and Singleton.
- [ ] Understand why DbContext is Scoped.
- [ ] Understand constructor injection.
- [ ] Understand IClock and SystemClock.
- [ ] Understand FakeClock.
- [ ] Understand Arrange–Act–Assert.
- [ ] Be able to explain the implementation without reading the code.

**Task 1 status: Implementation complete and test passed.**






# **Day 2 – Task 1: Dependency Injection at Depth**

Passed by mentor

This task is about understanding **Dependency Injection (DI)** more deeply.

You've already used DI in your Quotes API. For example, ASP.NET Core provides services such as repositories and database contexts to your API endpoints.

Today, the goal is to understand:

- Why we use Dependency Injection.
- What constructor injection means.
- The three DI lifetimes: Transient, Scoped, Singleton.
- Why choosing the wrong lifetime can cause bugs.
- Why we create an `IClock` interface.
- How fake dependencies make tests reliable.

Let's take it step by step.

## **1. What is Dependency Injection?**

Imagine your `CollectionService` needs a repository to save and retrieve collections.

One way to write it is:

```
public class CollectionService
{
    private readonly CollectionRepository _repository =
        new CollectionRepository();
}
```

Here, `CollectionService` creates its own repository using `new`.

**What is the problem?**

- `CollectionService` is tightly connected to `CollectionRepository`.
- Replacing the repository for testing becomes difficult.
- The service controls how its dependency is created.
- You may accidentally create many unnecessary instances.

Instead, we can ask ASP.NET Core's DI container to provide the dependency.

```
public class CollectionService
{
    private readonly ICollectionRepository _repository;

    public CollectionService(ICollectionRepository repository)
    {
        _repository = repository;
    }
}
```

Now `CollectionService` does not create the repository. It receives it from outside.

This is called **Dependency Injection**.

**Simple definition for interviews:**

Dependency Injection is a design technique where a class receives the objects it depends on from an external source instead of creating those objects itself.

## **2. What is a dependency?**

A dependency is simply something a class needs to do its work.

For example:

```
CollectionService
    |
    | needs
    v
ICollectionRepository
    |
    | implemented by
    v
CollectionRepository
```

Here:

- `CollectionService` is the class that needs something.
- `ICollectionRepository` is the dependency it requests.
- `CollectionRepository` is the actual implementation.

Other common dependencies include:

- `DbContext`
- `ILogger`
- `IClock`
- Validators
- HTTP clients

## **3. What is constructor injection?**

Constructor injection means providing a class's dependencies through its constructor.

Example:

```
public class CollectionService
{
    private readonly IClock _clock;

    public CollectionService(IClock clock)
    {
        _clock = clock;
    }
}
```

Let's understand the important lines:

| Code                              | Meaning                                     |
| --------------------------------- | ------------------------------------------- |
| `IClock`                          | Interface describing the clock dependency   |
| `_clock`                          | Private field that stores the dependency    |
| `CollectionService(IClock clock)` | Constructor that receives the dependency    |
| `_clock = clock`                  | Saves the received dependency for later use |

Why is constructor injection useful?

1. Dependencies are visible.
2. The class cannot be constructed without its required dependencies.
3. Testing becomes easier because we can pass fake implementations.
4. It reduces tight coupling between classes.

**Interview question: What is constructor injection?**

Constructor injection is a technique where dependencies are passed through a class constructor, making required dependencies explicit and easier to test.

## **4. The three Dependency Injection lifetimes**

This is the most important part of today's task.

A DI lifetime tells ASP.NET Core **how long an instance of a service should be reused**.

There are three main lifetimes.

### **A. Transient – New instance every time**

Transient

Whenever the DI container resolves the service, it creates a new instance.

Example registration:

```
builder.Services.AddTransient<IQuoteValidator, QuoteValidator>();
```

Imagine the application requests the validator three times:

**Transient example**

**Request 1**

# **A**

Instance 1

**Request 2**

# **B**

Instance 2

**Request 3**

# **C**

Instance 3

Each resolution creates a separate instance.

**When should we use Transient?**

- Small services.
- Validators.
- Stateless services that don't need to preserve instance state.

Stateless means the service does not keep changing data in its own fields between operations.

One clarification: transient does not automatically make a service thread-safe. Its dependencies and internal implementation still matter.

### **B. Scoped – One instance per request scope**

Scoped

A scoped service is created once within a particular DI scope and reused whenever it is requested inside that scope.

In a typical ASP.NET Core web application, one HTTP request gets one scope.

Example:

```
builder.Services.AddScoped<IQuoteRepository, QuoteRepository>();
```

Imagine two API requests:

**Scoped example**

**HTTP Request 1**

Repository resolved twice

Same instance

Resolve 1

Resolve 2

## **Instance A**

**HTTP Request 2**

Repository resolved twice

Same instance

Resolve 1

Resolve 2

## **Instance B**

Request 1 and Request 2 have different scoped instances.

**When should we use Scoped?**

- Repositories.
- Entity Framework Core `DbContext`.
- Services that work with request-specific data.

Why is `DbContext` usually scoped?

Because it tracks database changes for the current unit of work. Sharing the same context across unrelated web requests can cause data-tracking problems and concurrency issues.

### **C. Singleton – One instance for the application's lifetime**

Singleton

A singleton service is created once and reused throughout the application's lifetime.

Example:

```
builder.Services.AddSingleton<IClock, SystemClock>();
```

Imagine 100 API requests using the same clock service.

**Singleton example**

# **One instance**

**SystemClock**

Shared by the application

Request 1

Request 2

Request 3

All requests receive the same singleton instance.

**When should we use Singleton?**

- A system clock implementation.
- A thread-safe in-memory cache.
- Shared services that are safe to use concurrently.

Be careful: a singleton is shared across requests and potentially across many threads. Avoid storing request-specific or mutable shared data in it unless you have designed for concurrency.

### **Quick comparison**

| Lifetime  | Instance creation             | Common example        |
| --------- | ----------------------------- | --------------------- |
| Transient | Every resolution              | Validator             |
| Scoped    | Once per scope/request        | Repository, DbContext |
| Singleton | Once per application lifetime | System clock          |

## **5. What happens if we choose the wrong lifetime?**

This is an important interview topic because wrong lifetimes can create difficult bugs.

### **Example: Singleton holding a Scoped service**

Imagine this:

```
builder.Services.AddScoped<QuotesDbContext>();

builder.Services.AddSingleton<QuoteService>();
```

And `QuoteService` depends on `QuotesDbContext`.

**What's wrong?**

- `QuoteService` lives for the whole application.
- `QuotesDbContext` should live for one request scope.
- The singleton can end up holding a scoped dependency for much longer than intended.

This is called a **captive dependency**.

In ASP.NET Core, scope validation can detect this lifetime mismatch in common configurations and throw an error.

The safe approach is usually:

```
builder.Services.AddScoped<QuoteService>();
builder.Services.AddScoped<QuotesDbContext>();
```

Now both services share the appropriate request scope.

**Interview question: Why should a singleton not directly depend on a scoped service?**

Because the singleton outlives the scoped service's intended lifetime. It can retain request-specific state and cause incorrect behavior or lifetime validation errors.

## **6. What is an interface, and why use&#x20;**`IClock`**?**

Now let's understand the most interesting exercise in your task.

Normally, developers get the current time directly:

```
var createdAt = DateTimeOffset.UtcNow;
```

This works in a real application, but it creates a testing problem.

Imagine your test expects the item to have been created at:

```
2026-12-12 10:00:00 UTC
```

But the application calls `DateTimeOffset.UtcNow`, which returns the actual current time.

Your test cannot reliably control the result.

The solution is to create an abstraction called `IClock`.

### **What is an interface?**

An interface defines what a class must provide, without specifying how it does the work.

Example:

```
public interface IClock
{
    DateTimeOffset UtcNow { get; }
}
```

This says:

Any class implementing `IClock` must provide a `UtcNow` property.

### **Production implementation**

```
public class SystemClock : IClock
{
    public DateTimeOffset UtcNow => DateTimeOffset.UtcNow;
}
```

This implementation returns the actual current UTC time.

### **Register it in DI**

```
builder.Services.AddSingleton<IClock, SystemClock>();
```

This tells the DI container:

"When something requests `IClock`, provide the `SystemClock` implementation."

### **Inject it into CollectionService**

```
public class CollectionService
{
    private readonly IClock _clock;

    public CollectionService(IClock clock)
    {
        _clock = clock;
    }

    public void AddItem(Collection collection, string name)
    {
        var timestamp = _clock.UtcNow;

        collection.AddItem(name, timestamp);
    }
}
```

Notice the flow:

1. `CollectionService` requests `IClock`.
2. DI provides `SystemClock`.
3. `CollectionService` reads `_clock.UtcNow`.
4. It passes that timestamp to `Collection.AddItem()`.
5. The aggregate stores the timestamp it received.

### **Why is this better?**

Because during testing, we can replace `SystemClock` with a fake clock.

For example:

```
public class FakeClock : IClock
{
    public DateTimeOffset UtcNow { get; set; }
}
```

In a test:

```
var fixedTime = new DateTimeOffset(
    2026, 12, 12, 10, 0, 0, TimeSpan.Zero);

var fakeClock = new FakeClock
{
    UtcNow = fixedTime
};
```

Now the test controls the time.

The test can verify that the resulting collection item has exactly `fixedTime` as its timestamp.

**Production vs testing**

**Production**

`SystemClock`

Returns the actual current UTC time.

**Testing**

`FakeClock`

Returns a fixed time selected by the test.

Both implement `IClock`, so `CollectionService` doesn't need to change.

**Interview question: Why inject a clock instead of directly using&#x20;**`DateTime.UtcNow`**?**

Injecting a clock makes time controllable. Tests can use a fixed fake time, making timestamp-related tests predictable and repeatable.

## **7. What is a Fake dependency?**

A fake dependency is a replacement used during testing to control the behavior of a real dependency.

In your task:

- `SystemClock` is the real implementation.
- `FakeClock` is the testing implementation.
- Both implement `IClock`.

Why do we need this?

Suppose the test uses the real system clock. The expected timestamp can change every time the test runs.

With a fake clock, the test controls the timestamp.

This makes the test **deterministic**.

Deterministic means the same test conditions produce the same expected result every time.

### **Understanding your mentor's feedback**

Your mentor highlighted something important:

> The exact FixedTime assertion is sufficient. The extra comparison against DateTime.UtcNow makes the test depend on the real clock.

Let's understand that.

A good test checks:

```
Assert.Equal(fixedTime, item.CreatedAt);
```

This verifies that the aggregate stored the exact timestamp supplied by the fake clock.

An unnecessary additional check would be:

```
Assert.NotEqual(DateTimeOffset.UtcNow, item.CreatedAt);
```

Why is this unnecessary?

Because your test already knows the expected time. Comparing it with the real system clock introduces another source of changing data.

**Lesson:** A good unit test should control its inputs and verify the expected output, rather than depending on the actual system time.

## **8. What is a service registration?**

Service registration means telling the DI container which implementation to provide when a class requests a dependency.

Your assignment mentions registering three different lifetimes.

For example:

```
builder.Services.AddTransient<IQuoteValidator, QuoteValidator>();

builder.Services.AddScoped<IQuoteRepository, QuoteRepository>();

builder.Services.AddSingleton<IClock, SystemClock>();
```

Let's understand each line:

| Registration   | Meaning                                                   |
| -------------- | --------------------------------------------------------- |
| `AddTransient` | Create a new validator for each resolution.               |
| `AddScoped`    | Reuse the repository within the current scope.            |
| `AddSingleton` | Reuse the same clock instance throughout the application. |

You can also register EF Core like this:

```
builder.Services.AddDbContext<QuotesDbContext>(options =>
    options.UseSqlite(connectionString));
```

`AddDbContext` registers the context as scoped by default.

## **9. Important additional interview concepts**

These are related concepts worth understanding.

**1. Inversion of Control (IoC)**

Instead of a class controlling the creation of its dependencies, an external container controls their creation and provides them.

DI is a common way of implementing IoC.

**2. Tight coupling**

Two classes are tightly coupled when one class depends heavily on a specific implementation of another class.

Example:

```
var repository = new QuoteRepository();
```

The service directly depends on `QuoteRepository`.

**3. Loose coupling**

A class depends on an abstraction instead of a specific implementation.

Example:

```
public CollectionService(ICollectionRepository repository)
```

Now different implementations can be supplied without changing the service.

**4. Testability**

How easily a component can be tested independently.

DI helps because we can replace real dependencies with fake ones.

**5. Thread safety**

A service is thread-safe when it can safely be used by multiple threads at the same time without causing incorrect results.

This is particularly important for singleton services because they are shared.

**6. Service lifetime mismatch**

When a service depends on another service whose lifetime is incompatible with its own.

Example: a singleton directly depending on a scoped repository.

**7. Composition root**

The place where application dependencies are registered and assembled. In a typical ASP.NET Core application, this is in `Program.cs`.

## **10. How your complete task works**

**Dependency Injection flow**

**Program.cs**

Registers implementations and lifetimes

**DI Container**

Creates and provides required dependencies

**CollectionService**

Receives IClock and other dependencies through its constructor

**Collection Aggregate**

Receives and stores the timestamp

**During testing:** Replace `SystemClock` with `FakeClock` and verify the exact timestamp.

## **11. What you learned / What could break**

**What you learned**

- DI provides dependencies instead of creating them manually.
- Constructor injection makes dependencies clear.
- Transient creates a new instance for each resolution.
- Scoped reuses an instance within a scope.
- Singleton shares one instance for the application's lifetime.
- `IClock` makes time controllable in tests.
- Fake dependencies make tests predictable.
- Correct lifetimes help prevent hidden bugs.

**What could break?**

- Registering a scoped service as a dependency of a singleton.
- Using singleton services that contain unsafe shared mutable state.
- Forgetting to register an interface implementation.
- Calling `new` instead of injecting a dependency, bypassing DI.
- Using the real system clock inside a test that expects a fixed timestamp.
- Injecting a dependency but accidentally bypassing it in the actual method.

## **12. Interview questions to practise**

Try to explain these without looking at the answers.

1. What is Dependency Injection, and why do we use it?
2. What is the difference between Transient, Scoped, and Singleton?
3. Why is `DbContext` usually registered as Scoped?
4. Why can a Singleton depending on a Scoped service cause problems?
5. What is constructor injection?
6. What is the difference between an interface and its implementation?
7. Why did we introduce `IClock` instead of directly using `DateTimeOffset.UtcNow`?
8. What is a fake dependency?
9. What is loose coupling?
10. What is the difference between IoC and DI?

## **13. Check your understanding**

**Five-question quiz**

5/5 answered

**1. A validator is registered as Transient. What happens when it is resolved twice?**

Same instance

Two new instances

Correct — Transient creates a new instance for each resolution.

**2. Two API requests use a Scoped repository. What happens?**

Both requests share one instance

Each request gets its own instance

Correct — Each HTTP request normally has its own DI scope.

**3. Why is DbContext normally Scoped?**

It tracks changes within a request/unit of work

It should be shared by every user

Correct — A scoped context avoids sharing its tracked state across unrelated requests.

**4. Why did you create IClock?**

To make database queries faster

To control time in tests

Correct — A fake clock lets tests use a fixed timestamp.

**5. What is the problem with a Singleton holding a Scoped dependency?**

The scoped dependency may live longer than intended

The singleton is recreated every request

Correct — This is called a captive dependency.

Check my answers

**Score: 5/5**

**My recommendation:** Before moving on, make sure you can explain why `IClock` is useful without memorising the definition. The real lesson is that external dependencies such as the system clock should be replaceable so you can test your business logic reliably.

When you're ready, we can inspect your actual Day 2 Task 1 code, file by file, and connect these concepts to what you implemented.

