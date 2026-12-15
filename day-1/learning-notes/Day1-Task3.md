Let's understand this using one practical example: **A user creates a quote using Postman, and your ASP.NET Core API saves it into SQLite.**

We'll build a small imaginary Quotes API to understand the complete journey.

# **1. First, imagine the situation**

You have a Quotes API running at:

```
https://localhost:7072
```

You open Postman and send this request:

POST

\*\*[https://localhost:7072/api/quotes\*\*](https://localhost:7072/api/quotes**?utm_source=chatgpt.com)

REQUEST BODY — JSON

```
{
  "author": "Steve Jobs",
  "text": "Stay hungry, stay foolish."
}
```

**What do you expect?**

The API should save this quote in SQLite and return a success response.

But how does this happen internally?

# **2. Understand the five important players**

Before following the request, meet these components.

[API Testing for DummyJSON Endpoints using Postman - DEV Community](https://images.openai.com/static-rsc-4/DxUFwVQCUCTCszvAtiFXqxke6yjArcv0ftSV8D17KZsoKP6UkrkLT30fqls6O0w7VUCFQqLK19Nhuu6gE-JpWZ3EazkxvBNmiW9iv3Rm7lMlkcIXELXzx4isgYZt_7SGhKrqFIev1abiWkti8tW3k_zK9ugb3HV7RrcswrXESng?purpose=inline)

**1. Postman — Client**

Sends the HTTP request to your API.

[ASP.NET Core logo by columan | Redbubble](https://images.openai.com/static-rsc-4/w7CMg3SFks6kTXEFwMQ-RfiQLLF8BE367fkqIyJRjiLNmEMJXhPT20tc-6d8oo6uoeJblPUuNG0yKar8pKbv9OPPnUBtEkc9pjfYvqNzEtlZrpfdNaQ11_SWpbcThrJwjqHA8TkyWpiMVrUqj4nkUhI1g9uoeOEA3CdMwESOsTg?purpose=inline)

**2. ASP.NET Core — Web framework**

Receives the request and finds the correct endpoint.

**3. Dependency Injection — Service provider**

Supplies the repository and database context required by the endpoint.

**4. EF Core — Database communication**

Converts your C# operations into database operations.

[Logo SQLite – Logos PNG](https://images.openai.com/static-rsc-4/DB8WVS6NrLCtUSYIc2zTPGzrMvrfjPYZpaPLLiELKaGa-8ig6i55NjodHWZqWiL__4SWevhxL3ba1kAF3Oq8brovMP1dXTdtm6k7QmtOMoYPoCrfB7byzg0w9qPHn11PT6I-8w3z6cczqMbyPlGjM0DKm0LT-4oa8zA_FnqDFow?purpose=inline)

**5. SQLite — Database**

Permanently stores your quote.

# **3. Follow the POST request step by step**

## **Step 1: Postman sends the request**

You click Send in Postman.

Postman sends:

- HTTP method: `POST`
- URL: `/api/quotes`
- Content-Type: `application/json`
- Body: author and text

At this point, Postman doesn't know how your database works. It only knows that it is sending a request to your API.

## **Step 2: ASP.NET Core receives the request**

Your API is running because of:

```
app.Run();
```

ASP.NET Core uses its web server, normally Kestrel, to listen for HTTP requests.

The request enters the middleware pipeline.

### **What is middleware?**

Think of middleware as security and processing checkpoints through which a request travels.

For example:

```
Incoming request
      |
      v
Exception handling middleware
      |
      v
Routing
      |
      v
Endpoint execution
      |
      v
Outgoing response
```

Middleware can inspect, modify, pass along or handle requests and responses.

Your exception middleware is important because if an unexpected error occurs during endpoint execution, it can catch that exception and produce a standardized error response.

**Real-life example:** If SQLite is unavailable, an exception may occur. Exception middleware can handle it instead of exposing an unhandled exception to the client.

## **Step 3: ASP.NET Core finds the POST endpoint**

Somewhere in your endpoint registration, you have code conceptually like this:

```
app.MapPost("/api/quotes", async (
    CreateQuoteRequest request,
    IQuoteRepository repository,
    CancellationToken cancellationToken) =>
{
    // Create quote
});
```

ASP.NET Core looks at the incoming method and URL:

```
POST /api/quotes
```

It finds the matching endpoint.

Why doesn't it execute the GET endpoint?

Because HTTP method and route both matter.

| Request                | Matching endpoint      |
| ---------------------- | ---------------------- |
| `GET /api/quotes`      | Get all quotes         |
| `POST /api/quotes`     | Create quote           |
| `GET /api/quotes/5`    | Get quote with ID 5    |
| `DELETE /api/quotes/5` | Delete quote with ID 5 |

## **Step 4: Dependency Injection provides the repository**

Look at these endpoint parameters:

```
IQuoteRepository repository
```

You didn't manually write:

```
var repository = new QuoteRepository();
```

Why?

Because you registered the repository with DI during application startup:

```
builder.Services.AddScoped<
    IQuoteRepository,
    QuoteRepository>();
```

ASP.NET Core understands:

"When an endpoint asks for `IQuoteRepository`, provide an instance of `QuoteRepository`."

But there is another important detail.

Your repository itself requires `QuotesDbContext`:

```
public class QuoteRepository : IQuoteRepository
{
    private readonly QuotesDbContext _db;

    public QuoteRepository(QuotesDbContext db)
    {
        _db = db;
    }
}
```

DI provides the database context to the repository too.

The dependency chain looks like this:

**POST endpoint**

**IQuoteRepository**

Interface / contract

**QuoteRepository**

Actual implementation

**QuotesDbContext**

EF Core database context

**SQLite database**

This is Dependency Injection in action.

## **Step 5: Request JSON becomes a C# object**

Postman sends JSON:

```
{
  "author": "Steve Jobs",
  "text": "Stay hungry, stay foolish."
}
```

Your endpoint expects a C# object:

```
public class CreateQuoteRequest
{
    public string Author { get; set; } = "";

    public string Text { get; set; } = "";
}
```

ASP.NET Core uses JSON deserialization to convert the incoming JSON into a `CreateQuoteRequest` object.

The result is conceptually:

```
var request = new CreateQuoteRequest
{
    Author = "Steve Jobs",
    Text = "Stay hungry, stay foolish."
};
```

This process is called **request body binding and deserialization**.

Now your endpoint can work with normal C# objects rather than manually reading raw JSON.

## **Step 6: Validate the request**

Before saving anything, your API should check the input.

For example:

```
if (string.IsNullOrWhiteSpace(request.Author))
{
    // Return validation error
}
```

Suppose the client sends:

```
{
  "author": "",
  "text": ""
}
```

Your API should reject it with `400 Bad Request` and `ValidationProblemDetails`.

Why validate before saving?

Because invalid data should not enter your database.

## **Step 7: Endpoint calls the repository**

After validation, the endpoint calls something like:

```
var quote = await repository.CreateAsync(
    request,
    cancellationToken);
```

This means:

"Repository, please create this quote and save it."

The endpoint doesn't need to know the SQL command or SQLite implementation.

That is the benefit of separating endpoint logic from database logic.

## **Step 8: Repository uses EF Core**

Inside the repository, the code may look like:

```
public async Task<Quote> CreateAsync(
    CreateQuoteRequest request,
    CancellationToken cancellationToken)
{
    var quote = new Quote
    {
        Author = request.Author,
        Text = request.Text
    };

    _db.Quotes.Add(quote);

    await _db.SaveChangesAsync(cancellationToken);

    return quote;
}
```

Let's understand the two most important lines.

**First:**

```
_db.Quotes.Add(quote);
```

EF Core starts tracking the new quote as an entity that needs to be inserted.

**Second:**

```
await _db.SaveChangesAsync(cancellationToken);
```

EF Core sends the required insert operation to SQLite.

Conceptually, the SQL operation resembles:

```
INSERT INTO Quotes (Author, Text)
VALUES ('Steve Jobs', 'Stay hungry, stay foolish.');
```

You didn't write this SQL yourself. EF Core generates the appropriate database command.

SQLite stores the data.

**Before saving**

| Id | Author | Text |
| -- | ------ | ---- |
| —  | —      | —    |

SaveChangesAsync successful

**After saving**

| Id | Author     | Text                       |
| -- | ---------- | -------------------------- |
| 1  | Steve Jobs | Stay hungry, stay foolish. |

Illustrative database result. The actual ID is generated by the database and may differ.

## **Step 9: Repository returns the saved quote**

After `SaveChangesAsync()` succeeds, the repository returns the quote object to the endpoint.

The endpoint can now return:

```
return Results.Created(
    $"/api/quotes/{quote.Id}",
    quote);
```

This tells the client:

- The resource was created.
- Its location is `/api/quotes/{id}`.
- The response body contains the created quote.

## **Step 10: Postman receives the response**

Your Postman response should look conceptually like this:

**Response**

201 Created

```
{
  "id": 1,
  "author": "Steve Jobs",
  "text": "Stay hungry, stay foolish."
}
```

Illustrative response; actual JSON property names depend on your serialization settings and model.

Congratulations! One POST request has travelled from Postman through ASP.NET Core, DI, the repository and EF Core, into SQLite, and back to Postman.

# **4. What happens if something goes wrong?**

This is where your understanding becomes practical.

| Situation                       | Expected outcome                                 |
| ------------------------------- | ------------------------------------------------ |
| Valid quote                     | `201 Created`                                    |
| Empty author or text            | `400 Bad Request`                                |
| Database unavailable            | Usually `500 Internal Server Error`              |
| Endpoint not registered         | `404 Not Found`                                  |
| Request cancelled               | Cancellation may stop database work              |
| Repository not registered in DI | Application may fail when resolving the endpoint |

Notice that middleware, validation and DI solve different problems.

- Middleware handles request/response processing and cross-cutting concerns.
- Validation checks whether the data is acceptable.
- DI provides the services needed by your endpoint.
- EF Core performs database operations.

# **5. Let's check whether you really understand it**

Try answering these questions in your own words. Don't worry about perfect English; focus on the technical meaning.

**POST request understanding**

0/5 answered

**1. Postman sends a JSON body. Who converts that JSON into a C# request object?**

SQLite

ASP.NET Core model binding and JSON deserialization

Dependency Injection



**2. Your endpoint asks for IQuoteRepository. Who provides QuoteRepository?**

Postman

SQLite

Dependency Injection



**3. What does SaveChangesAsync() do?**

Starts the web server

Persists tracked changes to the database

Registers the repository



**4. Where does the actual quote data get stored?**

In Postman

In the repository interface

In the SQLite database



**5. The database throws an unexpected exception. Which component can handle it centrally?**

Exception-handling middleware

The POST URL

The DTO



Check answers

## **6. The most important interview explanation**

If an interviewer asks:

**"Explain what happens when a client sends a POST request to your ASP.NET Core API."**

You can answer in simple language:

> First, the client sends an HTTP POST request with JSON data. ASP.NET Core receives the request and matches it to the correct endpoint. The JSON body is converted into a C# request object, and the API validates the input. Dependency Injection provides the repository, which uses EF Core and DbContext to save the data into SQLite. After saving successfully, the API returns a 201 Created response to the client. If an unexpected error occurs, exception middleware handles it and returns a standardized error response.

That's the explanation I want you to be able to give confidently.

**Next, we can trace the exact same journey through your real&#x20;**`QuotesApi`**&#x20;code, one file and one method at a time.**

# **Day 1 – Task 3: ASP.NET Core 10 Minimal API**

This is a bigger and very important task because it introduces the foundation of a real backend application. You're moving from writing small programs to building an API that can receive HTTP requests, validate data, communicate with a database, and return consistent responses.

Your mentor has already accepted this task, so our goal is **not to rebuild it**. We will understand the code you wrote, why each part exists, how a request travels through the application, and what could break if something is missing.

## **1. First understand what you built**

You created a Quotes API with four endpoints:

| HTTP method | Endpoint                    | Purpose                        |
| ----------- | --------------------------- | ------------------------------ |
| GET         | `/api/quotes?page=N&size=N` | Get a paginated list of quotes |
| POST        | `/api/quotes`               | Create a new quote             |
| GET         | `/api/quotes/{id}`          | Get one quote by ID            |
| DELETE      | `/api/quotes/{id}`          | Delete a quote                 |

Think of the API as a bridge:

**Client**

Postman, curl, browser or frontend

HTTP request

**ASP.NET Core Minimal API**

Receives request, validates input and handles endpoint logic

**Repository + EF Core**

Works with quote data

**SQLite database**

Stores the quotes permanently

The response travels back to the client with an HTTP status code and, where appropriate, a response body.

## **2. Minimal API: what does it mean?**

ASP.NET Core is the framework used to build web applications and APIs using .NET.

A **Minimal API** is a way to build HTTP APIs with less setup and fewer files than the traditional Controller-based approach.

For example, a simple endpoint can look like this:

```
var builder = WebApplication.CreateBuilder(args);

var app = builder.Build();

app.MapGet("/hello", () => "Hello World!");

app.Run();
```

Let's understand the important parts:

- `WebApplication.CreateBuilder(args)` creates the application builder and prepares configuration, logging and dependency injection.
- `builder.Build()` builds the application.
- `app.MapGet()` registers an endpoint that responds to HTTP GET requests.
- `app.Run()` starts the web server and listens for requests.

### **Minimal API vs Controller API**

| Minimal API                                           | Controller API                                                  |
| ----------------------------------------------------- | --------------------------------------------------------------- |
| Uses methods like `MapGet` and `MapPost`              | Uses controller classes and action methods                      |
| Less initial setup                                    | More structured setup                                           |
| Good for small and large APIs                         | Good for applications that benefit from controller organization |
| Endpoint logic can be grouped using extension methods | Logic is grouped into controller classes                        |

Neither is automatically better. Both can build production APIs. Your assignment uses Minimal APIs but asks you to organize the code into extension methods so `Program.cs` stays small.

## **3. Understanding the four HTTP endpoints**

Before looking at the implementation, understand what each endpoint does.

### **A. GET – Retrieve all quotes**

```
GET /api/quotes?page=1&size=10
```

This asks the API to return quotes from the database.

The `page` and `size` values are query parameters.

- `page=1`: Give me the first page.
- `size=10`: Give me up to 10 quotes.

Why pagination?

Imagine your database contains 100,000 quotes. Returning all of them in one response would waste memory, bandwidth and time.

Pagination returns a manageable portion.

A common calculation is:

\\[ \text{Skip} = (\text{page} - 1) \times \text{size} \\]

For page 2 with size 10:

\\[ (2-1)\times10=10 \\]

The database query skips the first 10 records and returns the next 10.

### **B. POST – Create a quote**

```
POST /api/quotes
Content-Type: application/json
```

Request body:

```
{
  "author": "A. P. J. Abdul Kalam",
  "text": "Dream, dream, dream. Dreams transform into thoughts."
}
```

POST is used to submit data to the server, usually to create a new resource.

The API should:

1. Receive the JSON body.
2. Convert it into a C# object.
3. Validate the data.
4. Save it in the database.
5. Return an appropriate response, commonly `201 Created`.

### **C. GET – Retrieve one quote**

```
GET /api/quotes/5
```

Here, `5` is a route parameter, not a query parameter.

The API looks for the quote with ID 5.

- If found, it returns the quote.
- If not found, it should normally return `404 Not Found`.

### **D. DELETE – Delete a quote**

```
DELETE /api/quotes/5
```

This asks the API to delete the quote with ID 5.

If the quote exists, the API deletes it. If it doesn't exist, the API should return `404 Not Found`.

**Important distinction:**

- Query parameter: `/api/quotes?page=1`
- Route parameter: `/api/quotes/5`
- Request body: JSON sent with POST

These are common interview questions.

## **4. EF Core: how your API communicates with SQLite**

[Using EF Core Like a Pro: Performance, Patterns, and Modern Features in .NET 8–10 | by Rob Hutton | dotnet new() | Medium](https://images.openai.com/static-rsc-4/7wJCNoK3pihYyrCa6thUsHaslqvfonkBFA60M4qb6_Y8r4NJ50TqQnD3LC5UrS7TkDp96PpcVbSwcpj8M1_bn5VQXOT6lOcS9N5ZeuC6OwfKsfK7W0ULH7ImXMppiYLuz9n-FYnX1__PXP9xw_XrUZ_lDBuQmPxKu-jX0Mqo_Rk?purpose=inline)

**Entity Framework Core (EF Core)**

An Object-Relational Mapper (ORM) for .NET.

Normally, a database understands SQL, while your application works with C# objects.

EF Core connects these two worlds.

For example, imagine you have this C# class:

```
public class Quote
{
    public int Id { get; set; }

    public string Author { get; set; } = "";

    public string Text { get; set; } = "";
}
```

This class represents a quote in your application.

EF Core can map it to a database table:

| Id | Author               | Text        |
| -- | -------------------- | ----------- |
| 1  | A. P. J. Abdul Kalam | Dream big   |
| 2  | Steve Jobs           | Stay hungry |

This is called **object-relational mapping**.

### **Important EF Core concepts**

| Concept        | Simple explanation                                   |
| -------------- | ---------------------------------------------------- |
| Entity         | C# class representing stored data                    |
| `DbContext`    | Main EF Core class for interacting with the database |
| `DbSet<Quote>` | Represents a collection/table of quotes              |
| Migration      | Versioned change to database structure               |
| SQLite         | Lightweight relational database                      |
| LINQ           | C# syntax for querying data                          |

Example:

```
public class QuotesDbContext : DbContext
{
    public QuotesDbContext(DbContextOptions<QuotesDbContext> options)
        : base(options)
    {
    }

    public DbSet<Quote> Quotes => Set<Quote>();
}
```

What does this mean?

- `QuotesDbContext` represents the database session/context.
- `DbContextOptions` supplies configuration, such as the database provider.
- `DbSet<Quote>` represents the quotes collection.

### **How does EF Core save a quote?**

```
dbContext.Quotes.Add(quote);

await dbContext.SaveChangesAsync();
```

Step by step:

1. `Add()` tells EF Core that this is a new entity.
2. `SaveChangesAsync()` sends the necessary database operation.
3. SQLite stores the new record.
4. EF Core updates generated values such as the database ID.

**Important:** `Add()` alone does not necessarily save the record. `SaveChangesAsync()` is what persists the change.

## **5. Migrations: how database structure changes**

Imagine your first database table has:

```
Quotes
------
Id
Author
Text
```

Later, you decide to add a `CreatedAt` column.

You need to update the database structure without manually recreating the database.

That is where EF Core migrations help.

A migration is a recorded change to your database schema.

Typical commands:

```
dotnet ef migrations add InitialCreate
```

Creates a migration based on your entity and model configuration.

```
dotnet ef database update
```

Applies pending migrations to the database.

Your assignment specifically says migrations must be applied at startup. This means the application should check for pending migrations and apply them when it starts, rather than relying on you to remember to run the update command manually.

A typical EF Core operation is:

```
await dbContext.Database.MigrateAsync();
```

Why is this useful?

When a new developer or deployment environment starts the application with an empty database, the schema can be created and updated from the migrations.

One caution: automatic migrations at startup need to be managed carefully when several application instances start simultaneously or when production database changes require controlled release procedures.

## **6. Dependency Injection (DI): why use&#x20;**`IQuoteRepository`**?**

[Dependency Injection in .NET Explained: What It Solves and How to Use It Correctly | by Riddhi Shah | Medium](https://images.openai.com/static-rsc-4/Gp_d3ZL76OYgLBU2m2J3hIrZXACwrQC63H2pLxqs1SMOlc_C6A2-3VXVTrM_DQEbRlZG87eJ27vPsFkSnPa3AFDA4eNG1e5AU70ZNnfQ3qoNWpyM-Y1Mh0SpSoJybRUW_Cjnrsf3seplm5iWjGGcntdVP4hxINbeUzrAtXlKS7o?purpose=inline)

**Dependency Injection**

A way to provide a class with the objects it needs instead of making it create those objects itself.

Suppose your endpoint needs to retrieve quotes from the database.

One approach would be to create the repository manually inside the endpoint:

```
var repository = new QuoteRepository();
```

This creates tight coupling. The endpoint knows exactly which implementation it needs.

A better approach is to ask for an interface:

```
app.MapGet("/api/quotes", async (
    IQuoteRepository repository) =>
{
    var quotes = await repository.GetAllAsync();

    return Results.Ok(quotes);
});
```

ASP.NET Core automatically supplies the registered implementation.

### **What is an interface?**

An interface defines what a class must provide, without defining the actual implementation.

For example:

```
public interface IQuoteRepository
{
    Task<List<Quote>> GetAllAsync();
}
```

Implementation:

```
public class QuoteRepository : IQuoteRepository
{
    private readonly QuotesDbContext _db;

    public QuoteRepository(QuotesDbContext db)
    {
        _db = db;
    }

    public async Task<List<Quote>> GetAllAsync()
    {
        return await _db.Quotes.ToListAsync();
    }
}
```

Notice the relationship:

- `IQuoteRepository` defines the contract.
- `QuoteRepository` implements that contract.
- `QuotesDbContext` provides database access.
- The endpoint depends on the interface, not the concrete class.

### **What does Scoped mean?**

Your task says:

```
builder.Services.AddScoped<IQuoteRepository, QuoteRepository>();
```

There are three common DI lifetimes:

| Lifetime  | Meaning                                     | Typical example               |
| --------- | ------------------------------------------- | ----------------------------- |
| Transient | New instance each time requested            | Lightweight stateless service |
| Scoped    | One instance per HTTP request scope         | EF Core DbContext, repository |
| Singleton | One instance for the application's lifetime | Shared thread-safe service    |

Why Scoped for the repository?

A repository uses `DbContext`, which is normally registered as Scoped. Keeping the repository Scoped means it can share the same request scope and context.

**What could break?**

Registering a repository as Singleton while it depends on a Scoped DbContext can cause a lifetime error. A singleton could also accidentally retain state across different requests.

## **7. Async/await: why database operations are asynchronous**

Imagine your API receives a request to retrieve 100 quotes.

The database may take some time to respond.

With a synchronous operation, the request thread waits while the database works.

With asynchronous code:

```
var quotes = await dbContext.Quotes.ToListAsync();
```

The application can release the thread while waiting for the database operation to complete.

This helps the server handle more concurrent requests efficiently.

Understand these terms:

- `async`: Marks a method or lambda as asynchronous.
- `Task`: Represents an operation that may finish later.
- `await`: Waits for the asynchronous operation to complete without blocking the thread in the usual synchronous way.
- `ToListAsync()`: Executes a database query asynchronously and returns the results.

Compare:

```
var quotes = dbContext.Quotes.ToList();
```

with:

```
var quotes = await dbContext.Quotes.ToListAsync();
```

The first is synchronous; the second is asynchronous.

**Important:** `async` does not automatically make an operation faster. Its main benefit here is better scalability while waiting for I/O.

### **What is a CancellationToken?**

Imagine a user sends a request, then closes the browser or cancels the request.

Should the API continue doing unnecessary database work?

A cancellation token allows cancellation to flow through the application.

Example:

```
app.MapGet("/api/quotes", async (
    CancellationToken cancellationToken,
    QuotesDbContext db) =>
{
    var quotes = await db.Quotes
        .ToListAsync(cancellationToken);

    return Results.Ok(quotes);
});
```

The token is passed into EF Core's async query.

This allows the database operation to observe cancellation when supported by the provider.

Your assignment explicitly requires cancellation tokens to flow into EF queries. Merely accepting a token in the endpoint but not passing it to `ToListAsync`, `FirstOrDefaultAsync`, or other relevant EF async methods misses the point.

## **8. Validation and ValidationProblemDetails**

Validation means checking whether incoming data follows your application's rules.

For example, a quote should not have an empty author or empty text.

Imagine the client sends:

```
{
  "author": "",
  "text": ""
}
```

The API should reject this rather than store invalid data.

Possible validation rules:

- Author is required.
- Text is required.
- Author has a maximum length.
- Text has a maximum length.

A simple DTO might look like:

```
public class CreateQuoteRequest
{
    public string Author { get; set; } = "";

    public string Text { get; set; } = "";
}
```

A validation result can use the standard `ValidationProblemDetails` format:

```
{
  "title": "One or more validation errors occurred.",
  "status": 400,
  "errors": {
    "Author": [
      "Author is required."
    ],
    "Text": [
      "Text is required."
    ]
  }
}
```

Why is this useful?

The client receives a consistent response and can identify which fields need correction.

**Important distinction:**

- `400 Bad Request`: The client sent invalid input.
- `404 Not Found`: The requested resource does not exist.
- `500 Internal Server Error`: The server encountered an unexpected error.

Validation and exception handling are not the same thing. Invalid user input is an expected situation; an unexpected database failure is an exception.

## **9. Exception middleware and ProblemDetails**

Imagine the database becomes unavailable while the API is processing a request.

You don't want every endpoint to repeat the same `try/catch` code.

Exception middleware provides centralized handling.

A typical pipeline setup looks like:

```
app.UseExceptionHandler();
```

The actual configuration can vary, but the goal is to catch unhandled exceptions and return a standard error response.

Example:

```
{
  "type": "about:blank",
  "title": "An unexpected error occurred.",
  "status": 500
}
```

This format is called **ProblemDetails**.

It gives clients a predictable structure for understanding errors.

### **ProblemDetails vs ValidationProblemDetails**

| ProblemDetails                     | ValidationProblemDetails            |
| ---------------------------------- | ----------------------------------- |
| General API errors                 | Input validation errors             |
| Can represent a 404 or 500         | Usually represents a 400            |
| Contains general error information | Also contains field-specific errors |

A crucial security point: don't expose database connection strings, stack traces, passwords or internal implementation details in production error responses. Log technical details on the server, but return safe information to the client.

## **10. Structured logging with&#x20;**`ILogger<T>`

Logging helps you understand what happened inside your application.

For example:

```
logger.LogInformation(
    "Quote {QuoteId} was created",
    quote.Id);
```

This is structured logging.

Instead of constructing one long string, you provide a message template and named values.

The logging system can store `QuoteId` as a separate property, which makes searching and filtering easier.

Common log levels:

| Level       | Use                                         |
| ----------- | ------------------------------------------- |
| Trace       | Very detailed diagnostic information        |
| Debug       | Information useful while debugging          |
| Information | Normal application events                   |
| Warning     | Something unexpected but recoverable        |
| Error       | An operation failed                         |
| Critical    | A serious failure affecting the application |

Example:

```
logger.LogWarning(
    "Quote {QuoteId} was not found",
    id);
```

Why use `ILogger<T>`?

- It integrates with ASP.NET Core logging.
- It supports different logging providers.
- It supports structured properties.
- It avoids depending directly on a specific logging library.

## **11. Why split&#x20;**`Program.cs`**&#x20;into extension methods?**

Your assignment says:

- `AddInfrastructure()`
- `MapQuoteEndpoints()`
- `Program.cs` under 120 lines.

This is a code organization requirement.

Instead of putting database configuration, dependency registration, endpoint logic and middleware configuration all in one file, you separate responsibilities.

For example, your startup file might conceptually look like:

```
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddInfrastructure(builder.Configuration);

var app = builder.Build();

app.UseExceptionHandler();

app.MapQuoteEndpoints();

app.Run();
```

What does each extension do?

- `AddInfrastructure()` registers database services, repository implementations and other infrastructure dependencies.
- `MapQuoteEndpoints()` registers the four HTTP endpoints.
- `Program.cs` remains the application's startup entry point.

This is related to the **Single Responsibility Principle**: organize code so different parts have clear responsibilities.

It also makes the application easier to test, maintain and extend.

## **12. Complete code workflow: what happens when a request arrives?**

This is probably the most important part of the entire task. You should be able to explain the journey of a request without looking at the code.

Let's take this example:

```
POST /api/quotes
```

Request body:

```
{
  "author": "Steve Jobs",
  "text": "Stay hungry, stay foolish."
}
```

1. **Client sends the HTTP request**

   Postman or curl sends the POST request with JSON data.
2. **ASP.NET Core receives the request**

   The web server receives the request, and the ASP.NET Core middleware pipeline processes it.
3. **Endpoint matching**

   ASP.NET Core matches the request to the `MapPost("/api/quotes", ...)` endpoint.
4. **Dependency Injection provides dependencies**

   The endpoint receives the repository or other required services.
5. **Request binding and validation**

   The JSON body is converted into a C# request object. The application checks whether the author and text are valid.
6. **Repository performs the operation**

   The endpoint calls the repository's create method. The repository uses EF Core to interact with SQLite.
7. **Database saves the quote**

   EF Core executes the database operation through `SaveChangesAsync()`.
8. **API returns a response**

   The endpoint returns a successful response, commonly `201 Created`, with the created quote or its location.
9. **Logging records the event**

   The application logs useful information about the operation.

If something unexpected fails during processing, exception middleware can produce a standardized error response.

## **13. How all four endpoints use these concepts**

| Endpoint  | Database operation                     | Typical response          |
| --------- | -------------------------------------- | ------------------------- |
| GET all   | `ToListAsync()` with pagination        | `200 OK`                  |
| POST      | `Add()` + `SaveChangesAsync()`         | `201 Created`             |
| GET by ID | `FirstOrDefaultAsync()`                | `200 OK` or `404`         |
| DELETE    | Find, `Remove()`, `SaveChangesAsync()` | `204 No Content` or `404` |

Your actual implementation may use different repository method names. These are examples of the underlying operations.

## **14. Additional concepts worth understanding**

These aren't separate requirements, but they help you understand why the assignment is designed this way.

| Concept                | Why it matters                                                         |
| ---------------------- | ---------------------------------------------------------------------- |
| REST API               | Uses HTTP methods and resource-oriented URLs                           |
| HTTP status codes      | Communicate the result of a request                                    |
| JSON serialization     | Converts C# objects into JSON responses                                |
| Model binding          | Converts incoming request data into C# parameters/objects              |
| DTO                    | Defines the data accepted or returned by an API                        |
| ORM                    | Maps C# objects to relational database data                            |
| LINQ                   | Lets you query data using C#                                           |
| Middleware             | Processes requests and responses in a pipeline                         |
| Separation of concerns | Keeps endpoint, database and error-handling responsibilities organized |
| Repository pattern     | Separates data access from endpoint logic                              |

## **15. How to revise your actual project**

I tried opening the GitHub repository link, but it wasn't accessible through the browser here. So I haven't verified your actual implementation. The code above is illustrative, not a claim about your repository.

I want us to inspect your real code rather than assume how you implemented it.

Open PowerShell in `C:\Thinkschool` and run this single command:

```
Get-ChildItem .\day-1\piece3\QuotesApi -Recurse -File |
Where-Object {
    $_.Extension -in ".cs", ".csproj"
} |
Select-Object FullName
```

This will show the C# source files and project file without listing generated `bin` and `obj` files.

Paste the output here.

Then we'll inspect your files in this order:

1. `Program.cs` — understand application startup.
2. `AddInfrastructure()` — understand DI and database registration.
3. `MapQuoteEndpoints()` — understand all four endpoints.
4. Entity and DTO classes — understand the data structure.
5. `DbContext` — understand EF Core.
6. Repository interface and implementation — understand the repository pattern.
7. Middleware and validation — understand error handling.
8. Migrations — understand how the database schema is created and updated.

## **16. Knowledge check before we inspect the code**

**Day 1 Task 3 – Revision quiz**

5/5 answered

**1. What is the main responsibility of EF Core?**

Designing the frontend

Mapping C# objects to database operations

Handling HTTP routes

Correct — EF Core is an ORM that connects your C# objects with database data.

**2. Why register IQuoteRepository as Scoped?**

One instance for the entire application

A new instance for every property

One instance per request scope

Correct — Scoped lifetime is appropriate for a repository that depends on a scoped DbContext.

**3. Why pass CancellationToken to ToListAsync?**

To format JSON

To allow database work to observe cancellation

To create migrations

Correct — Cancellation can prevent unnecessary work when a request is cancelled.

**4. What is the difference between ProblemDetails and ValidationProblemDetails?**

They are identical

One is for general errors, the other includes field validation errors

One is only for successful responses

Correct — ValidationProblemDetails includes an errors collection for invalid fields.

**5. What does AddInfrastructure() help organize?**

Database and infrastructure service registration

HTML page rendering

Only HTTP status codes

Incorrect — It groups infrastructure registrations away from the main startup file.

Check answers

**Your score: 4/5**

**My suggested goal for this task:** Don't just memorize what `DbContext`, DI or middleware means. Be able to explain how one POST request travels from Postman to your SQLite database and back.

Once you share the file list, we'll start with your actual `Program.cs`, line by line, and understand what would happen if each important part were removed or changed.