# Piece 4 --- Round 1 Notes: Strategy Pattern Refactoring

> **Purpose:** Learning and interview-revision notes for the AI-assisted
> refactoring exercise.
>
> **Project:** `OrdersApi` (.NET / ASP.NET Core)\
> **Branch:** `piece4-ai-refactor`\
> **Round 1 outcome:** Strategy Pattern introduced for promotion
> calculations; 10 tests reported passing; no commit made.

------------------------------------------------------------------------

## 1. The original problem

`OrderService` creates orders and performs several calculations,
including subtotal, discounts, shipping, and tax.

Promotion behavior was originally handled by a `switch` statement:

  Promotion type   Behavior
  ---------------- ---------------------------------
  `PERCENT`        Calculate a percentage discount
  `AMOUNT`         Apply a fixed-amount discount
  `FREESHIPPING`   Waive shipping charges
  Anything else    Reject as unsupported

The code worked, but every new promotion type would require another case
in `OrderService`. As promotion rules grow, that service becomes harder
to maintain and test.

**The goal was not to fix a broken calculation.** It was to make
promotion behavior easier to extend while preserving existing business
behavior.

## 2. The Strategy Pattern

The Strategy Pattern is a **behavioral design pattern**. It encapsulates
interchangeable algorithms behind a common interface and lets the
application choose which implementation to use at runtime.

In this project:

-   The interface is `IPromotionStrategy`.
-   Each concrete strategy implements one promotion type.
-   `OrderService` selects and calls a strategy without containing each
    promotion algorithm itself.

### Before

``` text
OrderService
  └── switch (promotion.Type)
       ├── PERCENT
       ├── AMOUNT
       ├── FREESHIPPING
       └── default
```

### After

``` text
                    OrderService
                         |
                 IPromotionStrategy
                         |
             +-----------+-----------+
             |           |           |
          Percent      Amount    FreeShipping
          Strategy    Strategy    Strategy
```

## 3. Files created

Location:

``` text
OrdersApi/
└── Services/
    └── Promotions/
        ├── IPromotionStrategy.cs
        ├── PercentPromotionStrategy.cs
        ├── AmountPromotionStrategy.cs
        └── FreeShippingPromotionStrategy.cs
```

### 3.1 `IPromotionStrategy.cs` --- common contract

``` csharp
public interface IPromotionStrategy
{
    string Type { get; }

    PromotionResult Apply(Promotion promotion, decimal subtotal);
}
```

-   `Type` identifies the promotion type handled by the strategy.
-   `Apply` performs that strategy's promotion-specific behavior.
-   All strategies follow the same contract, so `OrderService` can work
    with the interface rather than concrete classes.

### 3.2 `PromotionResult` --- result data

This record was placed in the same file:

``` csharp
public record PromotionResult(
    decimal Discount,
    bool FreeShipping,
    string? Error = null)
{
    public static PromotionResult Fail(string error) =>
        new(0, false, error);
}
```

  Property         Meaning
  ---------------- --------------------------------------------------------
  `Discount`       Calculated discount amount
  `FreeShipping`   Whether shipping should be free
  `Error`          Optional error message; `null` means no strategy error

A C# `record` is useful for data-centric objects and provides
value-based equality. Here, `PromotionResult` carries the outcome of
applying a strategy.

`string?` means the error value is nullable.

`Fail` is a static helper that creates a failed result consistently.

### 3.3 `PercentPromotionStrategy.cs`

-   `Type` returns `"PERCENT"`.
-   Rejects a percentage greater than 100.
-   Calculates `subtotal * promotion.Value / 100`.
-   Returns no free-shipping flag.

Example: 10% of 200 = 20.

The existing shared validation checks negative values before the
strategy is called. The strategy retains the original rule that values
above 100 are invalid.

### 3.4 `AmountPromotionStrategy.cs`

-   `Type` returns `"AMOUNT"`.
-   Returns `promotion.Value` as the discount.
-   Does not cap the discount itself.

Example: if the fixed promotion value is 500, this strategy returns 500
even if the subtotal is 200. This is intentional: the existing
`OrderService` applies the overall discount cap afterward.

### 3.5 `FreeShippingPromotionStrategy.cs`

-   `Type` returns `"FREESHIPPING"`.
-   Returns a discount of zero.
-   Returns `FreeShipping = true`.

Free shipping changes the shipping charge; it does not reduce the
product subtotal.

## 4. Changes in `OrderService`

### 4.1 Inject all registered strategies

The constructor now receives:

``` csharp
IEnumerable<IPromotionStrategy> promotionStrategies
```

ASP.NET Core dependency injection supplies all registered
implementations of `IPromotionStrategy`.

The service stores them in:

``` csharp
private readonly IReadOnlyDictionary<string, IPromotionStrategy>
    _promotionStrategies;
```

### 4.2 Convert the collection into a dictionary

``` csharp
_promotionStrategies = promotionStrategies.ToDictionary(
    strategy => strategy.Type,
    StringComparer.OrdinalIgnoreCase);
```

Conceptually, the dictionary looks like:

  Key              Value
  ---------------- ---------------------------------
  `PERCENT`        `PercentPromotionStrategy`
  `AMOUNT`         `AmountPromotionStrategy`
  `FREESHIPPING`   `FreeShippingPromotionStrategy`

`ToDictionary` builds a dictionary using each strategy's `Type` as the
key.

`StringComparer.OrdinalIgnoreCase` makes key matching case-insensitive.
This preserves the old switch's case-insensitive behavior, which used
`ToUpperInvariant()`.

`IReadOnlyDictionary` exposes lookup operations without exposing
dictionary mutation through this field.

### 4.3 Find and execute the strategy

``` csharp
if (!_promotionStrategies.TryGetValue(
        promotion.Type,
        out var promotionStrategy))
{
    return OrderServiceResult.Failed(
        "Unsupported promotion type.",
        OrderFailureType.Validation);
}

var promotionResult =
    promotionStrategy.Apply(promotion, subtotal);

if (promotionResult.Error is not null)
{
    return OrderServiceResult.Failed(
        promotionResult.Error,
        OrderFailureType.Validation);
}

promotionDiscount = promotionResult.Discount;
freeShipping = promotionResult.FreeShipping;
```

How it works:

1.  `TryGetValue` searches for a strategy using the promotion type.
2.  If no strategy exists, the order receives the existing
    unsupported-type validation error.
3.  If a strategy exists, `Apply` executes its algorithm.
4.  If the strategy returns an error, `OrderService` converts it into an
    order validation failure.
5.  Otherwise, the discount and free-shipping result are used by the
    rest of order processing.

**Important:** `OrderService` does not need to know whether the selected
strategy is percentage, fixed amount, or free shipping. It calls the
common interface.

## 5. Why shared validation stayed in `OrderService`

The following checks still happen before strategy selection:

1.  Promotion exists and is valid/not expired.
2.  Order subtotal meets `MinimumAmount`.
3.  Promotion value is not negative.
4.  A matching strategy is found.
5.  The strategy applies its promotion-specific behavior.

Expiry, minimum amount, and negative-value checks apply to every
promotion type. Keeping them centralized avoids duplicating the same
checks in every strategy.

Responsibilities after refactoring:

  -----------------------------------------------------------------------
  Component                           Responsibility
  ----------------------------------- -----------------------------------
  `OrderService`                      Overall order creation and shared
                                      validation

  `PercentPromotionStrategy`          Percentage calculation and its
                                      upper-bound rule

  `AmountPromotionStrategy`           Fixed discount result

  `FreeShippingPromotionStrategy`     Free-shipping result
  -----------------------------------------------------------------------

This is an example of separation of concerns and supports the Single
Responsibility Principle.

## 6. Dependency injection in `Program.cs`

The strategies are registered as:

``` csharp
builder.Services.AddSingleton<
    IPromotionStrategy,
    PercentPromotionStrategy>();

builder.Services.AddSingleton<
    IPromotionStrategy,
    AmountPromotionStrategy>();

builder.Services.AddSingleton<
    IPromotionStrategy,
    FreeShippingPromotionStrategy>();
```

Because `OrderService` requests `IEnumerable<IPromotionStrategy>`, the
dependency injection container supplies all three registrations.

### Service lifetimes

  Lifetime    Meaning
  ----------- ----------------------------------------------------
  Singleton   One shared instance for the application's lifetime
  Scoped      One instance per request scope
  Transient   A new instance each time it is requested

Singleton was suitable here because the strategy implementations are
stateless: they have no instance fields, do not store request-specific
data, and do not depend on scoped services.

If a future strategy needs a scoped dependency or stores mutable state,
its lifetime must be reconsidered.

## 7. Tests added

Round 1 ended with **10 tests reported passing**:

  --------------------------------------------------------------------------
  Test group                                     Count Purpose
  ----------------------- ---------------------------- ---------------------
  Existing order-service                             4 Protect existing
  tests                                                order behavior

  New strategy tests                                 5 Test each strategy
                                                       and important
                                                       boundaries

  Unsupported-promotion                              1 Verify unknown
  test                                                 strategy types are
                                                       rejected

  **Total**                                     **10** 
  --------------------------------------------------------------------------

The five strategy tests cover:

1.  10% of 200 returns a discount of 20.
2.  Exactly 100% is accepted.
3.  A percentage above 100 returns an error.
4.  A fixed amount returns its configured value; the overall cap remains
    in `OrderService`.
5.  Free shipping returns zero discount and sets the free-shipping flag.

The unsupported-promotion test uses a valid promotion record with type
`"BOGO"`. It verifies:

-   `result.Success` is false.
-   The error is `"Unsupported promotion type."`.
-   The failure type is `OrderFailureType.Validation`.

The test is useful because the promotion passes shared validation and
fails specifically at strategy lookup. It exercises `OrderService` and
its strategy lookup using a fake repository.

## 8. Existing behavior that must be preserved

When reviewing this refactor, check that:

-   Shared validation still runs in the same order.
-   Existing error messages and failure types remain unchanged.
-   The discount cap using `Math.Min` remains in `OrderService`.
-   Free shipping still causes shipping charges to be skipped.
-   Unrelated tax, payment, stock, and order calculations are unchanged.

The amount strategy intentionally returns its full configured value. The
overall order service remains responsible for capping the final
discount.

## 9. Software engineering principles demonstrated

### Open/Closed Principle (OCP)

Software should be open for extension but closed for modification.

A new promotion can be implemented as another `IPromotionStrategy` class
without adding another promotion algorithm case to `OrderService`.

The new implementation still needs to be registered in dependency
injection.

### Dependency Inversion Principle (DIP)

`OrderService` depends on the abstraction `IPromotionStrategy`, not
directly on `PercentPromotionStrategy` or another concrete strategy.

### Separation of Concerns

Each strategy contains one promotion-specific behavior. The order
service handles the overall order workflow and shared checks.

### Dependency Injection

ASP.NET Core provides the strategy implementations to `OrderService`,
rather than the service manually creating them.

## 10. Interview explanation

**Question: Tell me about a refactoring task you completed.**

Sample answer:

> I refactored the promotion logic in an existing ASP.NET Core Order
> API. Initially, `OrderService` used a switch statement to handle
> percentage discounts, fixed discounts, and free shipping. Although it
> worked, adding more promotion types meant modifying the same service.
>
> I introduced the Strategy Pattern by creating an `IPromotionStrategy`
> interface and separate implementations for each promotion type. I
> registered the strategies with ASP.NET Core dependency injection and
> injected them into `OrderService` as an
> `IEnumerable<IPromotionStrategy>`.
>
> I converted that collection into a dictionary so the service could
> find a strategy by promotion type and call its common `Apply` method.
> I kept shared validation in `OrderService`, preserved the existing
> discount cap and free-shipping behavior, and added tests for the
> strategies and unsupported promotion types. The test suite reported
> all 10 tests passing.

Use this as a structure, not a script to memorize. Be ready to explain
every technical term and code decision.

## 11. Interview questions for revision

### Q1. What is the Strategy Pattern?

A behavioral design pattern that encapsulates interchangeable algorithms
behind a common interface and allows the application to choose one at
runtime.

### Q2. Why use an interface?

It defines a common contract. `OrderService` can use any implementation
without depending on its concrete class.

### Q3. Why inject `IEnumerable<IPromotionStrategy>`?

It allows ASP.NET Core dependency injection to provide all registered
implementations of the same interface.

### Q4. Why convert the collection into a dictionary?

To look up the correct strategy by promotion type without manually
checking each implementation.

### Q5. What does `StringComparer.OrdinalIgnoreCase` do?

It makes string key comparisons case-insensitive.

### Q6. Why use Singleton for these strategies?

They are stateless and have no request-specific dependencies, so sharing
their instances is safe.

### Q7. What is the Open/Closed Principle?

Software should allow new behavior to be added without repeatedly
modifying existing stable code.

### Q8. Why keep shared validation in `OrderService`?

Expiry, minimum amount, and negative-value checks apply to every
promotion type. Centralizing them avoids duplication.

### Q9. What is the difference between a unit test and an integration test?

A unit test checks a component in isolation. An integration test checks
how components work together. The individual strategy tests are unit
tests; the unsupported-promotion test exercises the service's strategy
lookup with a fake repository.

## 12. Useful commands from this exercise

Run from the Piece 4 project directory:

``` powershell
# Check the current branch
git branch --show-current

# Check modified and untracked files
git status --short

# Build the API project
dotnet build OrdersApi\OrdersApi.csproj --no-restore

# Run the tests
dotnet test --nologo

# Inspect tracked-file changes
git diff

# Check whitespace errors
git diff --check

# Summarize tracked-file changes
git diff --stat
```

Note: `git diff` does not show the contents of untracked files. Use
`git status --short` to identify them, and inspect their contents
separately.

## 13. AI code-review lessons

Claude proposed the Strategy Pattern refactor. The code was reviewed
rather than accepted blindly.

Review checklist:

-   Does the design solve the actual maintenance problem?
-   Are shared validations still centralized?
-   Are existing business rules preserved?
-   Are discount caps and free-shipping behavior unchanged?
-   Are dependency registrations correct?
-   Are strategy lifetimes appropriate?
-   Are tests covering both individual strategies and service-level
    lookup behavior?
-   Does the diff contain unrelated changes?
-   Do all tests pass?

**Core lesson:** AI-generated code is a proposal. The developer remains
responsible for understanding, reviewing, testing, and explaining it.

------------------------------------------------------------------------

## 14. Quick revision summary

If you only have two minutes before an interview, remember:

1.  **Problem:** A growing `switch` statement made promotion logic
    harder to extend.
2.  **Solution:** Strategy Pattern with `IPromotionStrategy`.
3.  **Implementations:** Percent, Amount, and FreeShipping strategies.
4.  **Selection:** Inject `IEnumerable<IPromotionStrategy>`, convert to
    a dictionary, use `TryGetValue`.
5.  **DI:** Register all three strategies as Singleton because they are
    stateless.
6.  **Shared validation:** Keep it in `OrderService`.
7.  **Testing:** Five strategy tests and one unsupported-type test,
    alongside four existing tests.
8.  **Result:** 10 tests reported passing; no commit made during Round
    1.

**Explain the reason behind each change, not just the names of the
design patterns.**
