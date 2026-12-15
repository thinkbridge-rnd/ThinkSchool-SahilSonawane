# Day 3 -- Task 4: Unit Tests with xUnit, FluentAssertions and NSubstitute

## 1. What was the goal?

Build the base of the testing pyramid: a separate `Quotes.Tests.Unit` project
with 20+ fast unit tests (no database, no HTTP, no `WebApplicationFactory`).

Requirements from the task:

-   xUnit + FluentAssertions + NSubstitute (or Moq).
-   One test class per production class.
-   Naming: `Method_StateUnderTest_ExpectedBehavior`.
-   Cover: validators (every branch), the `Quote.Create` factory (success +
    every failure mode), refresh-token reuse detection, and `IClock`-using
    services with a fake clock.
-   Every test follows AAA (Arrange, Act, Assert).
-   No SetUp methods that hide arrangement; be explicit in each test.
-   `[Theory]` + `[InlineData]` for parameterized cases.

Deliverable: 3 sample tests, an all-green run, and the total time.

## 2. The core lesson: testable code is designed, not added later

A unit test needs code that is:

1.  **Free of I/O**: no database, network or files.
2.  **Deterministic**: same input, same result, every run.
3.  **Fast**: milliseconds.

Piece 3's code failed this in exactly the places the task wanted tested:

```csharp
// piece3 RefreshTokenService: the reuse logic was buried in here
var refreshToken = await _dbContext.RefreshTokens...   // needs a database
if (refreshToken.ExpiresAt <= DateTime.UtcNow)          // depends on real time
```

So most of the work was **refactoring to make the code testable**. Writing the
tests afterward was the easy part.

| What was missing in piece 3 | What piece 4 added |
|---|---|
| No `Quote.Create`; `Quote` was a plain class | `Quote.Create(...)` returning `Result<Quote>` |
| Validation written inline in the endpoint lambda | `CreateQuoteRequestValidator` class |
| `DateTime.UtcNow` called directly | `IClock` + `SystemClock`, injected via DI |
| Reuse detection mixed with EF, transactions, logging | Pure `RefreshTokenPolicy` class |

## 3. `IClock`: controlling time

**Problem:** `DateTime.UtcNow` is a hidden input. You cannot test "a token
expiring exactly now is expired" against a real clock, and a test that passes
at 11:59 may fail at 12:00.

**Fix:** make time an explicit dependency.

```csharp
public interface IClock { DateTimeOffset UtcNow { get; } }

public sealed class SystemClock : IClock            // production: real time
{
    public DateTimeOffset UtcNow => DateTimeOffset.UtcNow;
}
```

```csharp
public TokenService(IOptions<JwtOptions> jwtOptions, IClock clock) { ... }
var now = _clock.UtcNow.UtcDateTime;
```

-   Production code registers it: `services.AddSingleton<IClock, SystemClock>()`.
-   Tests pass in a fake clock frozen at a chosen moment.

> **Concept: dependency injection as a test seam.** Anything your code
> *reaches out to grab* (time, random numbers, the database) is hard to test.
> Anything it *receives* can be replaced in a test.

## 4. `RefreshTokenPolicy`: separating decisions from I/O

The most important refactor. `RotateAsync` mixed two kinds of code:

| Decisions (pure logic) | Side effects (I/O) |
|---|---|
| Is the token missing, revoked, reused, expired or active? | Begin a transaction |
| Which tokens in the family get revoked? | Query the database |
| What does the replacement token look like? | Save, commit, log |

The **decisions** moved into a static class that works only on plain objects:

```csharp
public static RefreshTokenStatus Evaluate(RefreshToken? token, DateTime nowUtc)
{
    if (token is null)               return NotFound;
    if (token.RevokedAt is not null)
        return token.ReplacedByToken is null ? Revoked : Reused;
    if (token.ExpiresAt <= nowUtc)   return Expired;
    return Active;
}
```

`nowUtc` is a **parameter**, not even an `IClock`. A function whose output
depends only on its inputs is a **pure function**, the easiest code to test.

The service is now a thin layer: load data, ask the policy, save.

```csharp
var status = RefreshTokenPolicy.Evaluate(refreshToken, now);      // decide
if (status == RefreshTokenStatus.Reused)
{
    var family = await _dbContext.RefreshTokens.Where(...).ToListAsync(); // load
    RefreshTokenPolicy.RevokeFamily(family, now);                         // decide
    await _dbContext.SaveChangesAsync();                                  // save
}
```

> **Concept: functional core, imperative shell.** Keep the logic pure and
> push I/O to the edges. Unit test the core with many fast tests; integration
> test the shell with a few slow ones. This is what produces the pyramid shape.

**Why the order of checks matters:** the revoked/reused check runs *before*
the expiry check. If an attacker replays an old stolen token that has also
expired, we still want to detect the reuse and revoke the whole family, not
just reply "expired". The test
`Evaluate_WithRotatedTokenThatHasAlsoExpired_ReturnsReused` locks this in, so
a future refactor cannot change the order silently.

## 5. `Quote.Create` and `Result<T>`: a factory with explicit failure

Before, any code could build an invalid quote with `new Quote { Author = "" }`.
A **factory method** puts the rules in one place:

```csharp
public static Result<Quote> Create(string? author, string? text, string? ownerId)
{
    var errors = new List<string>();
    if (trimmedAuthor.Length == 0) errors.Add("Author is required.");
    ...
    return errors.Count > 0 ? Result<Quote>.Failure(errors)
                            : Result<Quote>.Success(new Quote { ... });
}
```

Why return `Result<T>` instead of throwing an exception?

-   Invalid user input is *expected*, not exceptional.
-   The caller is forced to check `IsSuccess`.
-   It collects **all** errors at once, not one at a time.
-   Tests are simple: assert on `result.Errors`; no `Assert.Throws` needed.

Known trade-off: `Quote` still has public setters, because the existing
authorization tests build quotes with `new Quote { Id = 1, OwnerId = "alice" }`.
So `Create` is the intended way to make a valid quote, but nothing forces it.

## 6. `CreateQuoteRequestValidator`: logic out of the endpoint

Piece 3 had about 25 lines of validation inside the `MapPost` lambda. Code
inside an endpoint lambda can only be tested over HTTP (an integration test).
In its own class it can be tested in about 1 ms:

```csharp
var errors = validator.Validate(request);
if (errors.Count > 0) return Results.ValidationProblem(errors, ...);
```

**Validator vs. factory: why both?**

| | Validator | `Quote.Create` |
|---|---|---|
| Serves | The API client | The domain |
| Example rule | "Author must be 2-100 chars" (UX rule) | "Author can't be empty" (invariant) |
| Output | Field-keyed errors for a 400 response | `Result<Quote>` |

## 7. How the tests are built

### Anatomy of one test

```csharp
[Fact]                                                       // one case
public void Evaluate_WithExpiryExactlyNow_ReturnsExpired()   // Method_State_Expected
{
    // Arrange: build everything here, visibly
    var now = new DateTime(2026, 1, 15, 12, 0, 0, DateTimeKind.Utc);
    var token = new RefreshToken { ExpiresAt = now };

    // Act: exactly ONE call
    var status = RefreshTokenPolicy.Evaluate(token, now);

    // Assert: check the outcome
    status.Should().Be(RefreshTokenStatus.Expired);
}
```

-   **The name** is the documentation. When it fails in CI you know what broke
    without opening the file.
-   **The fixed date** makes it deterministic. Never use `DateTime.Now` in a test.
-   **One Act line.** If you call two methods, you are probably testing two things.

### `[Theory]` + `[InlineData]`: one method, many cases

```csharp
[Theory]
[InlineData(null)]
[InlineData("")]
[InlineData("   ")]
public void Create_WithMissingAuthor_ReturnsAuthorRequiredError(string? author)
```

xUnit runs this 3 times and reports each run separately. Use it when **only
the input changes and the expected result stays the same**.

### Boundary value testing

For "2 to 100 characters", bugs hide at the edges (`<` vs `<=`), so test both
sides of each edge:

| Length | 1 | **2** | **100** | 101 |
|---|---|---|---|---|
| Expected | invalid | valid | valid | invalid |

Same idea for `Evaluate_WithExpiryExactlyNow_ReturnsExpired`, which checks
`<=` rather than `<`.

### NSubstitute: a fake made on the spot

```csharp
var clock = Substitute.For<IClock>();   // an object implementing IClock
clock.UtcNow.Returns(now);              // "when asked for UtcNow, return this"
var sut = new TokenService(options, clock);
```

`sut` = **System Under Test**, the object being tested.

### FluentAssertions features used

| Code | Checks |
|---|---|
| `.Should().Be(x)` | Equality |
| `.Should().BeEmpty()` / `.BeNull()` | Empty collection / null |
| `.Should().ContainSingle().Which.Should().Be("...")` | Exactly one item, then checks it |
| `.Should().BeEquivalentTo("a", "b")` | Same items, any order |
| `.Should().ContainKey("Author").WhoseValue.Should()...` | Dictionary key, then its value |
| `.Should().Be(x, "because ...")` | Adds a reason to the failure message |

Note: FluentAssertions 8.x is free only for non-commercial use. For work
projects, teams often pin 7.x or use Shouldly.

### Why no shared setup?

`TokenServiceTests` repeats the `JwtOptions` block three times on purpose.
The task says "no SetUp methods that hide arrangement": when a test fails, you
should understand it from that one method alone. In tests, **clarity matters
more than DRY**.

## 8. What the 43 tests cover

| Test class | Tests | Covers |
|---|---|---|
| `QuoteTests` | 15 | Success, trimming, missing author/text/owner, too-long author/text, all missing |
| `CreateQuoteRequestValidatorTests` | 15 | Valid, blank, too short, too long, exact boundaries, trimmed length, both invalid |
| `RefreshTokenPolicyTests` | 10 | Not found, active, expired, expiring exactly now, reused, reused-and-expired, revoked, family revocation, rotation |
| `TokenServiceTests` | 3 | Validity window from the fake clock, `ExpiresIn` seconds, claims |

## 9. Result: the pyramid, measured

| Suite | Tests | Time | Per test |
|---|---|---|---|
| Unit (`Quotes.Tests.Unit`) | 43 | 309 ms | ~7 ms |
| Integration (`QuotesApi.Tests`) | 19 | 11 s | ~580 ms |

```
Passed!  - Failed: 0, Passed: 43, Skipped: 0, Total: 43, Duration: 309 ms - Quotes.Tests.Unit.dll (net10.0)
```

Run them:

```
dotnet test day-3/piece4/Quotes.Tests.Unit
dotnet test day-3/piece4/QuotesApi.Tests
```

## 10. Known gaps

-   `RefreshTokenService` uses `IClock` but has no unit test with a fake
    clock. Its decisions are unit tested through `RefreshTokenPolicy`; its
    database work is covered by the integration test
    `Refresh_WhenRotatedTokenIsReused_RevokesFamilyAndRejectsActiveToken`.
-   `Collection.AddItem` still calls `DateTime.UtcNow` directly.

## 11. Practice exercises

1.  Open piece 3 and piece 4 `RefreshTokenService.cs` side by side and find
    where each decision moved.
2.  Read `RefreshTokenPolicy.cs`, then `RefreshTokenPolicyTests.cs`, and match
    each test to the line it covers.
3.  **Break things on purpose:** change `<=` to `<` in `Evaluate` and run the
    tests. Which test fails, and what does the message say? Then swap the
    revoked and expired checks and watch the reuse test catch it.
4.  Inject `IClock` into `Collection.AddItem` and write a unit test for it
    using the same pattern.

## 12. Key takeaways

-   Testable code is **designed**: inject what changes (time, I/O), keep
    decisions pure.
-   **Functional core, imperative shell** gives many fast unit tests and few
    slow integration tests: the pyramid.
-   A test name should read like a specification: `Method_State_Expected`.
-   Test the **edges** of every rule, not just the middle.
-   Prefer explicit arrangement in each test over shared setup.




# **Day 3 — xUnit with Fluent Assertions**

This task teaches you how to write **unit tests for individual classes and methods in your Quotes API**.

The goal is not just to check whether your API works. It is to test whether each individual piece of your application behaves correctly.

Your assignment asks you to use three testing libraries:

1. **xUnit** — runs your tests.
2. **FluentAssertions** — makes test assertions easier to read.
3. **NSubstitute or Moq** — creates fake dependencies for testing.

It also asks you to write at least 20 unit tests covering validators, the `Quote.Create` factory, refresh-token reuse detection and services that use `IClock`.

Let's understand everything step by step.

## **1. What is a unit test?**

A unit test checks one small unit of your application, usually one method or class, independently.

Imagine your Quotes API has a method:

```
public int Add(int a, int b)
{
    return a + b;
}
```

You want to check whether it returns the correct result.

A unit test could be:

```
[Fact]
public void Add_TwoNumbers_ReturnsTheirSum()
{
    // Arrange
    var a = 10;
    var b = 20;

    // Act
    var result = Add(a, b);

    // Assert
    result.Should().Be(30);
}
```

This test checks only the `Add` method.

It does not need:

- A database.
- An HTTP request.
- Postman.
- A running API server.

That's why unit tests are usually fast.

## **2. What is xUnit?**

xUnit is a testing framework for .NET applications.

It helps you:

- Create test classes.
- Write test methods.
- Run tests.
- Check whether tests pass or fail.

For example:

```
public class QuoteTests
{
    [Fact]
    public void Create_ValidInput_ReturnsQuote()
    {
        // Test logic
    }
}
```

Understand these two important terms:

| Term       | Meaning                                                      |
| ---------- | ------------------------------------------------------------ |
| `[Fact]`   | Marks a test that runs with one fixed set of inputs.         |
| `[Theory]` | Marks a test that runs multiple times with different inputs. |

You will use both in this assignment.

## **3. What is FluentAssertions?**

FluentAssertions is a library that makes test expectations readable.

Without FluentAssertions, you might write:

```
Assert.Equal(30, result);
```

With FluentAssertions:

```
result.Should().Be(30);
```

Both check the same thing.

But FluentAssertions reads almost like normal English:

> The result should be 30.

Some useful methods:

| Method         | What it checks     | Example                                   |
| -------------- | ------------------ | ----------------------------------------- |
| `.Be()`        | Exact equality     | `result.Should().Be(10)`                  |
| `.NotBe()`     | Not equal          | `result.Should().NotBe(0)`                |
| `.BeNull()`    | Is null            | `result.Should().BeNull()`                |
| `.NotBeNull()` | Is not null        | `result.Should().NotBeNull()`             |
| `.BeTrue()`    | Is true            | `isValid.Should().BeTrue()`               |
| `.BeFalse()`   | Is false           | `isValid.Should().BeFalse()`              |
| `.Contain()`   | Contains an item   | `names.Should().Contain("Sahil")`         |
| `.HaveCount()` | Collection count   | `quotes.Should().HaveCount(3)`            |
| `.Throw<T>()`  | Expected exception | `act.Should().Throw<ArgumentException>()` |

Example: testing a collection:

```
[Fact]
public void GetQuotes_WhenThreeQuotesExist_ReturnsThreeQuotes()
{
    // Arrange
    var quotes = new List<string>
    {
        "Quote A",
        "Quote B",
        "Quote C"
    };

    // Act
    var result = quotes;

    // Assert
    result.Should().HaveCount(3);
}
```

This is a simple demonstration. In your actual project, you should test the production class or method rather than testing a manually created list.

## **4. What is NSubstitute or Moq?**

Your production classes sometimes depend on other classes or services.

For example, imagine your `CollectionService` needs an `IClock` dependency to get the current time.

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

How can you test this service without depending on the real system clock?

You can use a fake dependency.

Two popular libraries are:

- NSubstitute
- Moq

Your assignment allows either one. You do not need both.

For example, using NSubstitute:

```
var clock = Substitute.For<IClock>();
```

This creates a substitute for `IClock`.

You can configure it to return a fixed time:

```
var expectedTime = new DateTimeOffset(
    2026, 12, 13, 10, 0, 0, TimeSpan.Zero);

clock.UtcNow.Returns(expectedTime);
```

Then pass it to your service:

```
var service = new CollectionService(clock);
```

Now your test controls the clock.

**Why is this useful?**

Imagine you test a service that creates a collection item with the current timestamp.

Without a fake clock, the result changes depending on when the test runs.

With a fake clock, you control the time and can verify the exact expected timestamp.

This is called a deterministic test: the same inputs produce the same expected result.

This builds on the `IClock` dependency-injection exercise you completed earlier.

## **5. What is SUT?**

You may see this term in testing tutorials.

**SUT = System Under Test.**

It means the production class or method that you are currently testing.

For example:

```
var clock = Substitute.For<IClock>();

var service = new CollectionService(clock);
```

Here:

- `CollectionService` = SUT.
- `IClock` substitute = dependency.
- The test checks the behaviour of `CollectionService`.

Remember this term for interviews.

## **6. One test class per production class**

Your assignment says:

> One test class per production class.

Suppose your production project has:

```
QuotesApi/
    Quote.cs
    QuoteValidator.cs
    RefreshTokenService.cs
    CollectionService.cs
```

Your unit test project could look like:

```
Quotes.Tests.Unit/
    QuoteTests.cs
    QuoteValidatorTests.cs
    RefreshTokenServiceTests.cs
    CollectionServiceTests.cs
```

The idea is simple:

- `Quote.cs` → `QuoteTests.cs`
- `QuoteValidator.cs` → `QuoteValidatorTests.cs`
- `RefreshTokenService.cs` → `RefreshTokenServiceTests.cs`
- `CollectionService.cs` → `CollectionServiceTests.cs`

This makes it easier to find the tests for a particular production class.

You should test actual production classes, not create test classes just to reach an arbitrary number of tests.

## **7. Understand the test naming convention**

Your assignment gives this format:

`Method_StateUnderTest_ExpectedBehavior`

Let's break it down.

Example:

```
Create_ValidInput_ReturnsQuote
```

| Part           | Meaning                |
| -------------- | ---------------------- |
| `Create`       | Method being tested    |
| `ValidInput`   | Situation being tested |
| `ReturnsQuote` | Expected result        |

Another example:

```
Create_EmptyText_ThrowsArgumentException
```

Meaning:

- Method: `Create`
- Situation: Empty text
- Expected behaviour: Throws an exception

This naming convention helps developers understand what a test checks without reading its entire code.

## **8. AAA pattern — Arrange, Act, Assert**

This is one of the most important concepts in your assignment.

Every test should follow three steps.

A

**Arrange**

Prepare the inputs, objects and dependencies required for the test.

Example: Create a valid quote title and instantiate the required objects.

A

**Act**

Execute the method you want to test.

Example: Call `Quote.Create()`.

A

**Assert**

Verify that the result matches your expectation.

Example: Check that the returned quote has the expected text.

Here is a complete example:

```
[Fact]
public void Create_ValidInput_ReturnsQuote()
{
    // Arrange
    var text = "Keep learning every day";
    var author = "Sahil";

    // Act
    var result = Quote.Create(text, author);

    // Assert
    result.Should().NotBeNull();
    result.Text.Should().Be(text);
    result.Author.Should().Be(author);
}
```

This is an illustrative example. Your actual `Quote.Create()` parameters and properties may differ.

**Why does your mentor want AAA?**

Because each test becomes easy to understand:

1. What did you prepare?
2. What did you execute?
3. What did you expect?

## **9. What does&#x20;**`[Theory]`**&#x20;and&#x20;**`[InlineData]`**&#x20;mean?**

Imagine a validator checks whether a quote's text is valid.

You want to test three invalid inputs:

- Empty string.
- Null.
- Whitespace.

You could write three separate test methods.

But xUnit offers `[Theory]` and `[InlineData]` to test multiple input values using one test method.

Example:

```
[Theory]
[InlineData("")]
[InlineData(" ")]
[InlineData("   ")]
public void Validate_InvalidText_ReturnsFalse(string text)
{
    // Arrange
    var validator = new QuoteValidator();

    // Act
    var result = validator.IsValid(text);

    // Assert
    result.Should().BeFalse();
}
```

What happens?

xUnit runs this same test three times:

| Test run | Input   |
| -------- | ------- |
| 1        | `""`    |
| 2        | `" "`   |
| 3        | `"   "` |

Each run is a separate test case.

**Difference:**

- `[Fact]`: One fixed test case.
- `[Theory]`: Multiple test cases using different input data.

Use `[Theory]` when the same behaviour needs to be checked against multiple inputs.

## **10. What does "every branch" mean?**

Your assignment says:

> Write 20+ unit tests covering validators (every branch).

A branch is a different path your code can take depending on a condition.

Imagine a validator:

```
public bool IsValid(string text)
{
    if (string.IsNullOrWhiteSpace(text))
        return false;

    if (text.Length > 500)
        return false;

    return true;
}
```

This method has three possible outcomes:

1. Text is empty or whitespace → `false`.
2. Text is longer than 500 characters → `false`.
3. Text is valid → `true`.

Your tests should cover all three.

| Test           | Input          | Expected |
| -------------- | -------------- | -------- |
| EmptyText      | `""`           | false    |
| WhitespaceText | `" "`          | false    |
| TooLongText    | 501 characters | false    |
| ValidText      | `"Learn C#"`   | true     |

Why test every branch?

Because testing only valid input does not tell you whether the validator correctly rejects invalid input.

Also, **branch coverage** is not exactly the same as line coverage. Running a line of code does not necessarily mean you tested both outcomes of its `if` condition.

## **11. What is a factory method? —&#x20;**`Quote.Create`

A factory method is a method that creates an object.

For example:

```
var quote = Quote.Create("Keep learning", "Sahil");
```

Instead of directly writing:

```
var quote = new Quote();
```

the factory controls how a valid `Quote` object is created.

Why is that useful?

Suppose your application has rules:

- Quote text cannot be empty.
- Author cannot be empty.
- Quote text cannot exceed a maximum length.

The factory can enforce these rules whenever a quote is created.

Your assignment says:

> Quote.Create factory (success + every failure mode).

That means test both successful and unsuccessful creation.

For example:

| Test          | Input                  | Expected behaviour |
| ------------- | ---------------------- | ------------------ |
| Valid input   | Valid text and author  | Quote created      |
| Empty text    | Empty text             | Failure            |
| Empty author  | Empty author           | Failure            |
| Text too long | Exceeds allowed length | Failure            |

These are examples. You must check your actual `Quote.Create()` implementation to identify every failure mode. Don't invent validation rules that your production code doesn't have.

**Important concept:** A unit test should verify that the factory protects the domain model's rules, not merely that it returns an object.

## **12. Test refresh-token reuse detection**

You already learned refresh-token rotation in Day 2.

Let's connect it to unit testing.

Suppose the refresh-token sequence is:

```
Login
  |
  v
Token A
  |
  | Refresh
  v
Token B (Token A revoked)
  |
  | Someone tries Token A again
  v
Reuse detected
  |
  v
Revoke token family
```

Your refresh-token service should detect that Token A has already been replaced.

What should you test?

| Test               | Situation                          | Expected behaviour           |
| ------------------ | ---------------------------------- | ---------------------------- |
| ValidRefresh       | Active refresh token               | New token issued             |
| ExpiredRefresh     | Refresh token expired              | Rejected                     |
| RevokedRefresh     | Refresh token revoked              | Rejected                     |
| ReusedRefresh      | Old replaced token presented again | Reuse detected               |
| ReuseRevokesFamily | Reuse detected                     | Related token family revoked |

The most important test is the last one.

It is not enough to detect reuse. Your implementation should also revoke the affected token family, according to your design.

You should also consider a test for a token that does not exist in the database.

**Why unit test this?**

Refresh-token reuse detection is a security feature. A mistake could allow a stolen refresh token to be reused.

Unit tests let you verify each scenario without making real HTTP requests.

## **13. Test services using a fake clock**

This requirement connects to your earlier `IClock` task.

Imagine a service that creates a collection item and records when it was created.

Your production code might look conceptually like this:

```
public class CollectionService
{
    private readonly IClock _clock;

    public CollectionService(IClock clock)
    {
        _clock = clock;
    }

    public void AddItem(Collection collection, Quote quote)
    {
        collection.AddItem(quote, _clock.UtcNow);
    }
}
```

The important part is:

```
_clock.UtcNow
```

The service doesn't directly call `DateTime.UtcNow`. It gets the time through the injected clock.

For testing, you can supply a fake clock:

```
public class FakeClock : IClock
{
    public DateTimeOffset UtcNow { get; set; }
}
```

Then your test can use a fixed timestamp:

```
[Fact]
public void AddItem_ValidQuote_UsesClockTimestamp()
{
    // Arrange
    var expectedTime = new DateTimeOffset(
        2026, 12, 13, 10, 0, 0, TimeSpan.Zero);

    var clock = new FakeClock
    {
        UtcNow = expectedTime
    };

    var service = new CollectionService(clock);

    // Create the required collection and quote here.

    // Act
    // Call service.AddItem(...).

    // Assert
    // Check that the created item has expectedTime.
}
```

The final object creation and assertion depend on your actual `Collection` and `Quote` classes.

Why use a fake clock instead of the real clock?

Imagine you use the real clock:

```
DateTimeOffset.UtcNow
```

The time changes every moment. Your expected value might differ from the actual value.

With a fake clock, you control the time.

For example:

```
Expected time: 10:00:00
Actual time:   10:00:00
```

This makes your test predictable.

## **14. Why does the assignment say no SetUp methods?**

xUnit supports a constructor in a test class to prepare common test data.

But your mentor specifically says:

> No SetUp methods that hide arrangement — be explicit per test.

They want each test to show its own Arrange section.

For example, avoid hiding important test inputs in a shared setup method:

```
public class QuoteTests
{
    private readonly Quote _quote;

    public QuoteTests()
    {
        _quote = Quote.Create("Some quote", "Sahil");
    }
}
```

Why?

When someone opens a test, they should be able to understand its inputs without searching elsewhere.

Prefer:

```
[Fact]
public void Create_ValidInput_ReturnsQuote()
{
    // Arrange
    var text = "Some quote";
    var author = "Sahil";

    // Act
    var result = Quote.Create(text, author);

    // Assert
    result.Should().NotBeNull();
}
```

**Important:** The assignment isn't banning every constructor in C#. It is asking you not to hide test-specific arrangement in shared setup code.

## **15. How should you plan the 20+ tests?**

Your mentor doesn't want 20 random tests. They want tests covering important behaviours and edge cases.

Here is an example test plan:

| Area                          | Suggested test cases |
| ----------------------------- | -------------------- |
| Validators                    | 6                    |
| `Quote.Create` factory        | 5                    |
| Refresh-token reuse detection | 5                    |
| `IClock`-using services       | 4                    |
| **Total**                     | **20**               |

These are suggested counts, not fixed requirements. The actual number depends on how many validation branches and failure modes your production classes contain.

For example, your validator tests might include:

- Null input.
- Empty input.
- Whitespace input.
- Valid input.
- Maximum allowed length.
- Exceeding maximum length.

Your factory tests might include:

- Valid quote.
- Empty text.
- Missing author.
- Text exceeding maximum length.
- Any other failure explicitly implemented in your factory.

Your refresh-token tests might include:

- Active token.
- Expired token.
- Revoked token.
- Reused token.
- Entire token family revoked after reuse.

Your clock-service tests might include:

- Uses injected clock timestamp.
- Uses a different timestamp when the fake clock changes.
- Does not use the real system clock.
- Passes the expected timestamp into the domain operation.

The exact cases should follow your real production code.

## **16. How to set up the test project**

Your assignment asks for a project called `Quotes.Tests.Unit`.

From your repository root, the general setup would be:

```
dotnet new xunit -n Quotes.Tests.Unit
```

Then add the required packages:

```
dotnet add .\Quotes.Tests.Unit package FluentAssertions
dotnet add .\Quotes.Tests.Unit package NSubstitute
```

Add a reference to the production project:

```
dotnet add .\Quotes.Tests.Unit reference .\QuotesApi\QuotesApi.csproj
```

The paths above are examples. Your actual production project location may be different.

You should also check the current FluentAssertions licensing and version terms before choosing a version for a professional or commercial project.

After setup, the structure might look like:

```
QuotesApi/
    Domain/
        Quote.cs
        QuoteValidator.cs
    Services/
        RefreshTokenService.cs
        CollectionService.cs

Quotes.Tests.Unit/
    QuoteTests.cs
    QuoteValidatorTests.cs
    RefreshTokenServiceTests.cs
    CollectionServiceTests.cs
```

To run the tests:

```
dotnet test
```

To see detailed test output:

```
dotnet test --verbosity normal
```

## **17. Unit tests vs integration tests**

You have worked with both in your Thinkschool assignments.

| Unit testing                                 | Integration testing                                 |
| -------------------------------------------- | --------------------------------------------------- |
| Tests an individual class or method          | Tests multiple components working together          |
| Usually avoids real database and HTTP server | May use a test database and HTTP client             |
| Uses fakes or substitutes for dependencies   | Tests actual application wiring                     |
| Usually very fast                            | Usually slower                                      |
| Example: `Quote.Create()`                    | Example: POST `/api/quotes` returns 401 without JWT |

Think of it this way:

- Unit test: Does my `Quote.Create()` method reject invalid input?
- Integration test: Does my complete API reject a request with an expired JWT?

Both are important. They find different kinds of problems.

## **18. Common mistakes to avoid**

1. Testing only valid inputs and ignoring invalid inputs.
2. Testing a fake implementation instead of the real production class.
3. Using the real system clock instead of a fake clock.
4. Writing assertions that don't actually verify the expected behaviour.
5. Hiding important test inputs in shared setup methods.
6. Writing 20 tests that all check almost the same thing.
7. Mocking every dependency, even when a simple real object would work.
8. Forgetting to test boundary conditions, such as maximum allowed length and one character beyond it.
9. Testing only that an exception occurs without checking that the correct exception is thrown.
10. Confusing unit tests with integration tests.

## **19. What did you learn? What could break?**

**What I learned:**

- xUnit is used to create and execute .NET tests.
- FluentAssertions makes assertions readable.
- NSubstitute creates substitute dependencies.
- SUT means System Under Test.
- AAA means Arrange, Act, Assert.
- `[Fact]` tests one fixed scenario.
- `[Theory]` and `[InlineData]` test multiple input scenarios.
- Fake clocks make time-dependent tests predictable.
- Every important validation branch and factory failure mode should be tested.

**What could break?**

- A missing validation branch could allow invalid data.
- A broken factory could create invalid domain objects.
- Incorrect refresh-token reuse detection could create a security vulnerability.
- A service could ignore the injected clock and use the real system time.
- Poor assertions could allow broken behaviour to pass tests.

## **20. Check your understanding**

**Unit testing quiz**

0/5 answered

**1. What does SUT mean?**

System Under Test

Software Unit Tool

Service Using Tests



**2. What does AAA stand for?**

Add, Apply, Assert

Arrange, Act, Assert

Authenticate, Authorize, Allow



**3. When should you use [Theory] with [InlineData]?**

When testing multiple inputs using the same test logic

Only when testing databases

When creating production classes



**4. Why use a fake clock?**

To make tests run faster by skipping all assertions

To control the timestamp and make tests predictable

To connect to Azure



**5. What should a Quote.Create test cover?**

Only successful creation

Only exceptions

Successful creation and every implemented failure mode



Check answers

**My recommendation before implementation:** First inspect your existing `Quote`, validators, refresh-token service and `IClock`-using services. Make a list of their actual methods, conditions and failure cases. Then write tests against those methods.

If you share your project folder structure or the relevant `.cs` files, I can help you build the 20+ tests step by step without rewriting code that already works.&#x20;
