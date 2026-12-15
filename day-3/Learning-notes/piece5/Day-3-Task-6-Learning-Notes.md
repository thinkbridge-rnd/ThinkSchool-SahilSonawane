# Day 3 -- Task 6: Integration Tests with WebApplicationFactory

## 1. What was the goal?

Build the middle of the testing pyramid: a `Quotes.Tests.Integration` project
that boots the **real** QuotesApi (`Program.cs`) in memory and sends real HTTP
requests through the full pipeline.

Requirements from the task:

-   Use `WebApplicationFactory<Program>` from `Microsoft.AspNetCore.Mvc.Testing`.
-   Override the `DbContext` with in-memory SQLite via `ConfigureWebHost`.
-   Override `IClock` with a fake. **Everything else stays real.**
-   10+ tests covering every endpoint, success and failure paths,
    auth-required endpoints with and without tokens, validation returning
    ProblemDetails, and EF migrations applied.
-   Each test gets its own `HttpClient` and a **fresh database**. Never share
    state between tests.

Deliverable: the factory subclass, 2 tests (one happy, one error path) and the
test run output.

## 2. Why this concept matters

Unit tests (Task 4) prove the **logic** is right. They cannot tell you whether
the app is **wired** correctly:

| Bug | Unit test catches it? | Integration test catches it? |
|---|---|---|
| Forgot to register a service in DI | No | Yes: 500 at runtime |
| Endpoint missing `.RequireAuthorization(...)` | No | Yes: "no token" test gets 200, not 401 |
| A LINQ query EF cannot translate to SQL | No | Yes: real SQLite runs it |
| A migration missing for a new column | No | Yes: migration test fails |
| JSON property named `author` vs. `access_token` | No | Yes: client cannot read the response |
| Validation not returning ProblemDetails | No | Yes: content type is checked |

This is the **middle of the pyramid**: fewer tests than the unit layer,
slower (~150 ms each), and focused on wiring rather than rules.

## 3. `WebApplicationFactory<Program>`: what it does

-   Runs your real `Program.cs`: same DI, middleware, auth, routing, migrations.
-   Hosts it on an **in-memory test server**: no port, no network.
-   `factory.CreateClient()` returns an `HttpClient` wired straight into the
    pipeline.
-   `factory.Services` gives access to the app's DI container (for seeding
    data and checking the database).

### Real `Program` vs. a hand-built host

The older `QuotesApi.Tests` project (piece 3) built a **small app by hand**
with selected services. That tests pieces, not the real app, and it can
**drift**: add middleware to `Program.cs` and those tests never see it.
`WebApplicationFactory<Program>` always tests the real thing.

In .NET 10 the generated `Program` class is public, so no
`public partial class Program { }` was needed.

## 4. The factory: what gets replaced and why

```csharp
public sealed class QuotesApiFactory : WebApplicationFactory<Program>
{
    private readonly SqliteConnection _connection = new("DataSource=:memory:");

    public QuotesApiFactory() { _connection.Open(); }

    public FakeClock Clock { get; } = new(DateTimeOffset.UtcNow);

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("Jwt:Key", JwtSigningKey);

        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<DbContextOptions<AppDbContext>>();
            services.RemoveAll<IDbContextOptionsConfiguration<AppDbContext>>();
            services.AddDbContext<AppDbContext>(o => o.UseSqlite(_connection));

            services.RemoveAll<IClock>();
            services.AddSingleton<IClock>(Clock);

            services.PostConfigure<JwtBearerOptions>("EntraJwt", options =>
                options.ConfigurationManager =
                    new StaticConfigurationManager<OpenIdConnectConfiguration>(
                        new OpenIdConnectConfiguration()));
        });
    }
}
```

| Replaced | With | Why |
|---|---|---|
| File database `quotes.db` | In-memory SQLite, one per factory | Fast, isolated, no leftover files |
| `IClock` | `FakeClock` | Time-based rules become testable |
| Entra OpenID metadata | Static empty configuration | Tests must never call `login.microsoftonline.com` |
| Environment | `"Testing"` | `"Development"` runs the user seeder, which needs a secret |
| `Jwt:Key` | A test key via `UseSetting` | The real key lives in user secrets, which tests don't load |

**Stays real:** middleware, the `InternalJwt` scheme, authorization policies,
the owner handler, validation, EF Core, repositories, migrations.

## 5. Lessons from the snags

### 5.1 In-memory SQLite lives only while its connection is open

`DataSource=:memory:` creates a database that **disappears when the
connection closes**. So the factory opens one connection in its constructor,
passes that *connection object* (not a connection string) to `UseSqlite`, and
closes it in `DisposeAsync`. Every `DbContext` in that factory shares the
same database.

### 5.2 Removing the real DbContext registration (EF Core 9/10)

`AddDbContext` registers two things: `DbContextOptions<AppDbContext>` and an
`IDbContextOptionsConfiguration<AppDbContext>`. Remove **both** before adding
the test one, otherwise the real `UseSqlite("Data Source=quotes.db")` still
runs. Proof it worked: no `quotes.db` file appeared after the run.

### 5.3 `ConfigureTestServices` vs. `ConfigureServices`

`ConfigureTestServices` runs **after** `Program.cs` has registered its
services, so removals and replacements win. `ConfigureServices` can run
before, and the app would then overwrite the test registrations.

### 5.4 `UseSetting` for configuration Program reads early

`AddJwtAuthentication` reads `Jwt:Key` from `builder.Configuration` before
`Build()`, and throws if it's missing. `builder.UseSetting(...)` is applied
early enough for that. Configuration added through
`ConfigureAppConfiguration` can arrive too late for code that runs before
`Build()`.

### 5.5 The fake clock vs. JWT expiry (important)

`TokenService` uses `IClock` to set token expiry, but the **JWT middleware
checks expiry against real time**. A fake clock frozen in the past (e.g.
2026-01-15) would make every issued token already expired → 401 everywhere.

Fix: a fake clock that **starts at the real current time** and can be moved
forward:

```csharp
public sealed class FakeClock(DateTimeOffset start) : IClock
{
    public DateTimeOffset UtcNow { get; private set; } = start;
    public void Advance(TimeSpan by) => UtcNow = UtcNow.Add(by);
}
```

This also lets a test check refresh-token expiry without waiting 7 days:

```csharp
factory.Clock.Advance(TimeSpan.FromDays(7) + TimeSpan.FromSeconds(1));
var response = await client.PostAsJsonAsync("/api/auth/refresh", ...);
response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
```

### 5.6 Login tokens have no scope claim

`POST /api/quotes` requires the claim `scope: quotes.write`, but
`TokenService` only adds the user id and email. So a logged-in user cannot
create quotes through the real login flow.

Fix for tests: `TestAuth.CreateAccessToken(factory, userId, scopes)` mints a
JWT signed with the app's own configured key, issuer and audience. The real
`InternalJwt` scheme still validates the signature, issuer, audience and
lifetime, so authentication is tested for real. One separate test
(`Login_ThenCallProtectedEndpoint_AcceptsIssuedAccessToken`) uses a real
`/login` token from start to finish.

## 6. Isolation: a fresh app and database per test

```csharp
await using var factory = new QuotesApiFactory();   // new app + new DB
var client = factory.CreateClient();                // new HttpClient
```

-   Every test creates its own factory. `await using` disposes the app and
    closes the connection, so the database is deleted.
-   Trade-off: simplest and fully isolated, but each test pays app startup
    (~100-200 ms). A shared factory with a fresh database per test is faster
    but more complex. The next piece (Testcontainers) is where startup cost
    starts to matter.
-   Proven by `EachFactory_StartsWithEmptyDatabase`: seeds a quote in one
    factory, then checks a second factory's database is empty.

### Seeding through DI

```csharp
await using var scope = factory.Services.CreateAsyncScope();
var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
db.Users.Add(user);
await db.SaveChangesAsync();
```

Passwords are hashed with `BCrypt.HashPassword(password, workFactor: 4)`: a
low work factor keeps tests fast, and `Verify` accepts any cost.

### Response DTOs live in the test project

The tests read responses into their own records (`QuoteDto`, `TokensDto`),
not the app's classes. If the API renames a JSON property, the tests break,
just as a real client would.

## 7. What the 31 tests cover

| Endpoint | Tests |
|---|---|
| `GET /api/quotes` | Valid paging returns page 2; invalid paging → 400 ProblemDetails |
| `GET /api/quotes/{id}` | Exists → 200; missing → 404 |
| `POST /api/quotes` | Scope + valid → 200 and saved; no token → 401; no scope → 403; invalid body → 400 ProblemDetails |
| `DELETE /api/quotes/{id}` | Owner → 204; no token → 401; non-owner → 403 and quote kept; missing → 404 |
| `POST /api/auth/login` | Valid → tokens; wrong password → 401; issued token works on a protected endpoint |
| `POST /api/auth/refresh` | Active → rotated; reused → 401 and family revoked; expired (clock advanced) → 401 |
| `POST /api/auth/logout` | 204, then refresh fails |
| `POST /api/collections` | Valid → 201 + Location; short name → 400 |
| `GET /api/collections/{id}` | Exists with items; missing → 404 |
| `POST /api/collections/{id}/items` | Adds item; unknown quote → 404; duplicate → 400 ProblemDetails |
| `DELETE /api/collections/{id}/items/{quoteId}` | Removes → 204; not in collection → 404 |
| Migrations | All applied, none pending; every table exists; databases are isolated |

## 8. Checking that the tests can fail

A test that can never fail proves nothing. Two experiments:

| Change made to the app | Result | Lesson |
|---|---|---|
| Removed `.RequireAuthorization("can-edit-quotes")` from `POST /api/quotes` | `CreateQuote_WithTokenMissingWriteScope_ReturnsForbidden` failed: *expected 403, found 200* | The tests really guard the policy |
| Removed `app.UseAuthentication()` | Nothing failed | Since .NET 7, ASP.NET Core adds auth middleware automatically when auth services are registered. The line was never needed. |

## 9. Result: the pyramid, measured

| Suite | Tests | Time | Per test |
|---|---|---|---|
| Unit (`Quotes.Tests.Unit`) | 43 | ~0.3-1 s | ~7 ms |
| Integration (`Quotes.Tests.Integration`) | 31 | ~4-5 s | ~150 ms |
| Older hand-built host (`QuotesApi.Tests`) | 19 | ~9-11 s | ~500 ms |

```
Passed!  - Failed: 0, Passed: 31, Skipped: 0, Total: 31, Duration: 4 s - Quotes.Tests.Integration.dll (net10.0)
```

Run them:

```
dotnet test day-3/piece5/Quotes.Tests.Integration
dotnet test day-3/piece5/Quotes.Tests.Unit
dotnet test day-3/piece5/QuotesApi.Tests
```

## 10. Findings about the app

-   **Collection endpoints have no authentication.** Anyone can create a
    collection with any `ownerId`. The tests document current behavior; they
    don't fix it.
-   **Login tokens never carry `quotes.write`**, so real logged-in users
    cannot create quotes.
-   `Collection.AddItem` still uses `DateTime.UtcNow`, so the fake clock does
    not control collection timestamps.
-   The older `QuotesApi.Tests` overlaps with the new project; only the new
    one boots the real `Program`.

## 11. Practice exercises

1.  Remove the `IDbContextOptionsConfiguration` removal line from the factory
    and run the tests. Does a `quotes.db` file appear?
2.  Change `FakeClock` to start at `2026-01-15` and run
    `Login_ThenCallProtectedEndpoint_AcceptsIssuedAccessToken`. Explain the 401.
3.  Remove `.RequireAuthorization()` from `DELETE /api/quotes/{id}`. Which
    tests fail?
4.  Add `[Authorize]`-style protection to `POST /api/collections` and write
    the "without token → 401" test first.

## 12. Key takeaways

-   Unit tests check **rules**; integration tests check **wiring**.
-   Boot the **real** `Program`; replace only the boundaries (database, clock,
    external identity provider).
-   In-memory SQLite needs one **open connection** for its lifetime.
-   Use `ConfigureTestServices` so test registrations win, and `UseSetting`
    for configuration read before `Build()`.
-   A fake clock must agree with anything still using **real** time (JWT
    validation).
-   One factory per test gives full isolation at the cost of startup time.
-   Break the code on purpose to prove the tests can fail.


# **Day 3 — Integration tests with WebApplicationFactory**

This task teaches you how to test your **entire Quotes API application without manually starting the API server or using Postman**.

You have already learned unit testing. Now you're moving one level higher: integration testing.

The key idea is:

> Start your real ASP.NET Core application inside a test environment, send HTTP requests to it, and verify the actual responses.

Let's understand each part in simple language.

## **1. What is an integration test?**

Imagine your Quotes API has these components:

- API endpoints
- Authentication middleware
- Authorization policies
- Services
- Repository
- Entity Framework Core
- SQLite database

When you test only `Quote.Create()`, you're testing one small part.

But when you send a POST request to `/api/quotes`, multiple components work together.

An integration test checks whether these components work together correctly.

For example:

1. Send a POST request.
2. ASP.NET Core receives the request.
3. Authentication checks the JWT.
4. Authorization checks the permission.
5. The endpoint validates the request.
6. The service processes the operation.
7. EF Core saves the data.
8. The API returns an HTTP response.

An integration test can verify this complete flow.

## **2. What is&#x20;**`WebApplicationFactory<TProgram>`**?**

This is the most important concept in this assignment.

`WebApplicationFactory<TProgram>` comes from:

`Microsoft.AspNetCore.Mvc.Testing`

It creates an in-memory test host that starts your real ASP.NET Core application.

Think of it as a temporary version of your API that exists only while tests are running.

**Your integration test**

Sends HTTP request

**WebApplicationFactory**

Test host

Starts your real ASP.NET Core app

**Real application pipeline**

Middleware → Authentication → Authorization → Endpoints → Services → EF Core

**Test database**

Temporary SQLite database

You don't need to manually run:

```
dotnet run
```

You don't need to open Postman.

The test host runs the application for you.

### **What does&#x20;**`TProgram`**&#x20;mean?**

In:

```
WebApplicationFactory<Program>
```

`Program` refers to the entry point of your ASP.NET Core application.

It tells the factory which application it should start.

For Minimal API projects, you may need to expose the `Program` class to the test project using:

```
public partial class Program { }
```

This is commonly added at the end of your production `Program.cs` file when the generated `Program` type is otherwise inaccessible to the test project.

## **3. What does "No HTTP" mean in the assignment?**

Your assignment says:

> No HTTP, no real DB, full pipeline.

There is a small terminology detail worth understanding.

`WebApplicationFactory` normally uses ASP.NET Core's `TestServer` and an `HttpClient`.

So your test still sends HTTP-style requests, for example:

```
var response = await client.GetAsync("/api/quotes");
```

But it does **not** send the request over a real network to a separately running API server.

The request is handled inside the test process.

Compare:

| Normal API testing         | WebApplicationFactory         |
| -------------------------- | ----------------------------- |
| Start API separately       | Factory starts API for tests  |
| Postman or external client | Test's `HttpClient`           |
| Real network connection    | In-process test server        |
| Database may be shared     | Can use a fresh test database |
| Manual testing             | Automated testing             |

So remember: **in-process HTTP testing, not external network testing.**

## **4. What is&#x20;**`ConfigureWebHost`**?**

Your production API already has its own configuration.

For example, it may register:

- SQLite database.
- Real clock.
- Authentication.
- Authorization.
- Services.
- Repositories.

But during tests, you don't always want the production database or real clock.

You want to replace only selected dependencies.

That's what `ConfigureWebHost` helps you do.

Example:

```
public class QuotesApiFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.ConfigureServices(services =>
        {
            // Replace selected production services here.
        });
    }
}
```

Understand the purpose:

- `WebApplicationFactory<Program>` starts your real application.
- `ConfigureWebHost` allows test-specific configuration.
- `ConfigureServices` allows you to change the dependency registrations.

You are not creating a completely different API. You are changing selected dependencies for the test environment.

## **5. Override DbContext to use in-memory SQLite**

This is another important requirement.

Your actual Quotes API uses EF Core with SQLite.

For integration tests, you don't want tests to modify your real `quotes.db`.

Instead, create a separate temporary database.

Your assignment suggests **in-memory SQLite**.

What does that mean?

An in-memory SQLite database is a database stored in memory instead of a normal database file.

For example:

```
Production:
QuotesApi → quotes.db

Integration test:
QuotesApi → temporary in-memory SQLite database
```

**Production database**

**quotes.db**

A database file on disk

**Test database**

**In-memory SQLite**

Temporary database used by tests

Why SQLite instead of EF Core's InMemory provider?

Because SQLite is a relational database.

It supports relational database behaviour such as:

- SQL queries.
- Constraints.
- Foreign keys.
- Transactions.
- Relational data types and operations.

The EF Core InMemory provider is not a relational database. It can behave differently from your real SQLite database.

Using SQLite in-memory gives you a more realistic integration test.

### **Important: SQLite connection lifetime**

There is a detail beginners often miss.

An in-memory SQLite database exists only while its underlying connection remains open.

If the connection closes, the database may disappear.

That's why test factories commonly keep a `SqliteConnection` open for the lifetime of the test factory.

Conceptually:

```
var connection = new SqliteConnection("Data Source=:memory:");
connection.Open();
```

Then configure your application's DbContext to use that connection.

The factory should dispose of the connection when the test finishes.

This ensures that the application can continue using the same temporary database throughout that test.

## **6. What does "Override IClock with a fake" mean?**

You already learned this in your unit-testing task.

Your production application might register:

```
builder.Services.AddSingleton<IClock, SystemClock>();
```

The real clock returns the current system time.

But in tests, time should be predictable.

So you replace it with a fake clock:

```
public class FakeClock : IClock
{
    public DateTimeOffset UtcNow { get; set; }
}
```

You can set it to a fixed time:

```
var fakeClock = new FakeClock
{
    UtcNow = new DateTimeOffset(
        2026, 12, 13, 10, 0, 0, TimeSpan.Zero)
};
```

Now all services that receive this fake clock can use the same controlled timestamp.

**Why?**

Suppose you test an endpoint that creates a quote and stores its creation time.

If you use the real clock, the result changes every time.

With a fake clock, you can verify the exact expected time.

### **What does "Anything else stays real" mean?**

This is very important.

You should replace only dependencies that need to be isolated or controlled.

| Component                    | Test behaviour       |
| ---------------------------- | -------------------- |
| ASP.NET Core middleware      | Real                 |
| Routing                      | Real                 |
| Authentication configuration | Real                 |
| Authorization policies       | Real                 |
| API endpoints                | Real                 |
| Application services         | Real                 |
| Repositories                 | Real                 |
| EF Core                      | Real                 |
| Database                     | Test SQLite database |
| Clock                        | Fake clock           |

Why keep everything else real?

Because the purpose of integration testing is to check whether your actual application components work together.

If you replace everything with mocks, you are no longer testing the complete application pipeline.

## **7. What does "each test gets its own HttpClient and a fresh DB" mean?**

This is one of the most important requirements in the assignment.

Imagine you have two tests.

**Test A: Create a quote**

1. Starts the test application.
2. Creates a fresh database.
3. Sends a POST request.
4. Quote is saved.
5. Test finishes.

**Test B: Get quotes**

1. Starts a separate test application.
2. Creates another fresh database.
3. Sends a GET request.
4. Finds no quotes because this database is empty.
5. Test finishes.

**Test A**

HttpClient A

Database A

Quote created

**Test B**

HttpClient B

Database B

Empty database

Why do this?

Because tests should not depend on each other.

Imagine Test A creates a quote and Test B expects an empty database. If both tests share a database, the result of Test B might depend on whether Test A ran first.

This is called a **test isolation problem**.

Your mentor wants each test to run independently.

### **How do you achieve this?**

A common approach is:

- Create a new `WebApplicationFactory` for each test.
- Give it a new SQLite in-memory connection.
- Create an `HttpClient` from that factory.
- Dispose of the client and factory after the test.

Conceptually:

```
using var factory = new QuotesApiFactory();
using var client = factory.CreateClient();
```

Your factory should create and manage a unique database connection for that test.

Don't use one shared factory with one shared database for all tests if your assignment requires a fresh database per test.

## **8. What are the 10+ integration tests you need?**

Your assignment says:

> Write 10+ integration tests covering every endpoint, success + failure paths.

Let's build a test plan using your Quotes API endpoints.

Your earlier API had these main quote endpoints:

- GET `/api/quotes`
- POST `/api/quotes`
- GET `/api/quotes/{id}`
- DELETE `/api/quotes/{id}`

You may also have authentication and collection endpoints, so include those if they are part of the piece you're testing.

Here is a suggested test plan:

| No. | Test                               | Expected result           |
| --- | ---------------------------------- | ------------------------- |
| 1   | Get quotes successfully            | 200                       |
| 2   | Get quote by existing ID           | 200                       |
| 3   | Get quote by missing ID            | 404                       |
| 4   | Create quote with valid input      | 201                       |
| 5   | Create quote with invalid input    | 400                       |
| 6   | Delete existing quote              | Expected success response |
| 7   | Delete missing quote               | 404                       |
| 8   | Create quote without token         | 401                       |
| 9   | Delete quote without token         | 401                       |
| 10  | Create quote with valid token      | 201                       |
| 11  | Create quote with wrong permission | 403                       |
| 12  | Verify migrations are applied      | Expected schema exists    |

This gives you 12 suggested test cases.

The exact expected status codes should match your API's actual endpoint design.

### **What does validation returning ProblemDetails mean?**

Suppose a client sends:

```
{
  "text": "",
  "author": ""
}
```

The request is invalid because required fields are missing or empty.

Instead of returning a random error message, ASP.NET Core can return a standard error response called `ProblemDetails`.

Example:

```
{
  "type": "https://tools.ietf.org/html/rfc9110#section-15.5.1",
  "title": "One or more validation errors occurred.",
  "status": 400,
  "errors": {
    "text": ["Text is required."]
  }
}
```

Your integration test should check more than just status 400.

It can verify:

- HTTP status is 400.
- Response content type is appropriate for ProblemDetails.
- Response contains the expected validation error.

Why is this useful?

It proves that your API's real validation pipeline produces the expected error format.

## **9. What does "EF migrations applied" mean?**

You have already learned EF Core migrations.

A migration describes a change to your database schema.

For example:

```
InitialCreate
    ↓
AddCollectionsAggregate
    ↓
AddQuoteSoftDelete
    ↓
AddQuoteOwnerId
```

When your application starts, it may apply migrations using:

```
await dbContext.Database.MigrateAsync();
```

Your integration test should verify that the test database has the expected schema after application startup.

For example, if your latest migration adds an `OwnerId` column to the `Quotes` table, your test should be able to verify that this column exists.

Why test this?

Because your application might work with an old local database but fail when a fresh database is created.

The migration test proves that a new database can be built using your migration history.

**Important difference:**

- `EnsureCreated()` creates a database directly from the current EF model.
- `Migrate()` applies your actual migration history.

For this assignment, if you want to test migrations, use `Migrate()` rather than `EnsureCreated()`. Otherwise, you are not actually testing whether your migrations work.

## **10. How does the project structure look?**

You will create a separate project called `Quotes.Tests.Integration`.

For example:

```
Thinkschool/
│
├── QuotesApi/
│   ├── Program.cs
│   ├── Data/
│   ├── Models/
│   ├── Services/
│   └── Endpoints/
│
├── Quotes.Tests.Unit/
│   ├── QuoteTests.cs
│   └── QuoteValidatorTests.cs
│
└── Quotes.Tests.Integration/
    ├── QuotesApiFactory.cs
    ├── QuotesEndpointsTests.cs
    ├── AuthenticationTests.cs
    ├── ValidationTests.cs
    └── MigrationTests.cs
```

What each file does:

| File                      | Responsibility                                  |
| ------------------------- | ----------------------------------------------- |
| `QuotesApiFactory.cs`     | Starts your application with test configuration |
| `QuotesEndpointsTests.cs` | Tests quote endpoints                           |
| `AuthenticationTests.cs`  | Tests authentication and authorization          |
| `ValidationTests.cs`      | Tests invalid request handling                  |
| `MigrationTests.cs`       | Tests database migrations                       |

### **Required package**

The main package is:

`Microsoft.AspNetCore.Mvc.Testing`

It provides `WebApplicationFactory`.

You can create the project and add the package with:

```
dotnet new xunit -n Quotes.Tests.Integration

dotnet add .\Quotes.Tests.Integration package Microsoft.AspNetCore.Mvc.Testing
```

You will also need a project reference to your API and the SQLite EF Core provider if they are not already available through your project references.

## **11. Unit tests vs integration tests**

Let's compare the two Day 3 assignments.

| Feature      | Unit tests              | Integration tests                    |
| ------------ | ----------------------- | ------------------------------------ |
| Project      | `Quotes.Tests.Unit`     | `Quotes.Tests.Integration`           |
| Main purpose | Test individual classes | Test application components together |
| Framework    | xUnit                   | xUnit                                |
| Assertions   | FluentAssertions        | FluentAssertions                     |
| Dependencies | Often substituted       | Mostly real                          |
| Database     | Usually none            | Test SQLite                          |
| HTTP         | No                      | In-process `HttpClient`              |
| Example      | `Quote.Create()`        | POST `/api/quotes`                   |

A simple way to remember:

- Unit test: Does this individual method work?
- Integration test: Do these application components work together?

## **12. Common mistakes to avoid**

1. Accidentally connecting integration tests to your real `quotes.db`.
2. Sharing one in-memory SQLite database across multiple tests.
3. Closing the SQLite connection too early.
4. Replacing real application services with mocks unnecessarily.
5. Using `EnsureCreated()` when you intend to test migrations.
6. Testing only successful API requests and ignoring failure cases.
7. Forgetting to test protected endpoints without a token.
8. Forgetting to check the response body for ProblemDetails.
9. Reusing data created by another test.
10. Forgetting to dispose of `HttpClient`, factory and database connection resources.

## **13. What did you learn? What could break?**

**What I learned:**

- `WebApplicationFactory` starts my real ASP.NET Core application in a test environment.
- `HttpClient` sends requests to the in-process test server.
- `ConfigureWebHost` allows test-specific service configuration.
- In-memory SQLite provides a temporary relational database.
- Fake clocks make integration tests predictable.
- Integration tests verify endpoints, middleware, authentication, authorization and EF Core together.
- Every test should have its own database to avoid shared state.
- EF migrations should be tested against a fresh database.

**What could break?**

- Wrong test database configuration could modify the real database.
- A closed SQLite connection could cause the database to disappear.
- Shared databases could cause tests to interfere with each other.
- Missing migrations could break application startup.
- Incorrect authentication configuration could cause valid tokens to be rejected.
- Invalid requests might return an unexpected error format.

## **14. Interview questions**

**Q1. What is&#x20;**`WebApplicationFactory`**?**

It is a testing utility that starts an ASP.NET Core application in a test host so we can test it using an `HttpClient`.

**Q2. Why use in-memory SQLite instead of EF Core InMemory?**

SQLite is relational and behaves more like a real relational database.

**Q3. Why should each test have a fresh database?**

To prevent one test's data from affecting another test.

**Q4. What is the difference between&#x20;**`EnsureCreated()`**&#x20;and&#x20;**`Migrate()`**?**

`EnsureCreated()` creates the schema directly from the current model. `Migrate()` applies the actual EF Core migrations.

**Q5. Why use a fake clock?**

To control time and make tests predictable.

**Q6. Does WebApplicationFactory test the real application?**

Yes, it runs the real application pipeline with selected test-specific dependencies replaced.

## **15. Quick revision quiz**

**Integration testing quiz**

5/5 answered

**1. What is the main purpose of WebApplicationFactory?**

Create database migrations

Start the real ASP.NET Core app inside a test host

Generate JWT tokens

Correct — It starts the application in a test environment.

**2. Does HttpClient communicate over a real network in the usual WebApplicationFactory setup?**

Yes, always

No, it uses an in-process test server

It connects to Azure

Correct — The request is handled by TestServer inside the test process.

**3. Why use in-memory SQLite?**

It is a relational database suitable for isolated tests

It permanently stores production data

It removes the need for EF Core

Correct — SQLite provides relational database behaviour without a persistent database file.

**4. Why does each test need a fresh database?**

To make the API faster

To prevent test data from affecting other tests

To create a new Git branch

Correct — Fresh databases provide test isolation.

**5. Which EF Core method should you use to test actual migrations?**

EnsureCreated()

Migrate()

SaveChanges()

Correct — Migrate applies the migration history to the database.

**Your score: 5/5**

Try again

**My recommendation for implementation:** Don't start writing all 10 tests immediately. First understand and create the test factory. Once you can start the application and successfully call one GET endpoint using `HttpClient`, the remaining tests will be much easier.

When you're ready, share your current `Program.cs` and project folder structure. We can build `Quotes.Tests.Integration` step by step, verifying each change before moving to the next.
