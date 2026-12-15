# Day 3 – ASP.NET Core Authorization
## Learning Notes: Claims, Policies and Custom Authorization

### 1. Authentication vs Authorization

**Authentication** answers: Who are you?

**Authorization** answers: What are you allowed to do?

Example:
- Authentication verifies that Alice is logged in.
- Authorization checks whether Alice has permission to create or delete a quote.

HTTP status codes:
- `200 OK` – Request succeeded.
- `401 Unauthorized` – User is not authenticated.
- `403 Forbidden` – User is authenticated but doesn't have permission.
- `404 Not Found` – Requested resource doesn't exist.

### 2. What is a Claim?

A claim is a piece of information about an authenticated user.

Examples:
- User ID
- Email
- Role
- Permission or scope

In our project, we used:

```csharp
new Claim(ClaimTypes.NameIdentifier, user.Id.ToString())
```

This stores the user's ID in the JWT.

We also used a `scope` claim to represent permission:

```text
scope = quotes.write
```

### 3. What is Policy-Based Authorization?

A policy defines a rule that a user must satisfy to access an endpoint.

We created the `can-edit-quotes` policy in `Program.cs`:

```csharp
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("can-edit-quotes", policy =>
        policy.RequireClaim("scope", "quotes.write"));
});
```

**Understanding:**

- `AddPolicy()` defines an authorization policy.
- `RequireClaim()` checks whether the user has a specific claim.
- `"scope"` is the claim name.
- `"quotes.write"` is the required claim value.

We applied the policy to the POST endpoint:

```csharp
}).RequireAuthorization("can-edit-quotes");
```

Now, the user must be authenticated and possess the required scope.

### 4. What is IAuthorizationRequirement?

`IAuthorizationRequirement` represents a condition that must be satisfied for authorization to succeed.

We created:

**QuoteOwnerRequirement.cs**

```csharp
using Microsoft.AspNetCore.Authorization;

namespace QuotesApi.Authorization;

public sealed class QuoteOwnerRequirement : IAuthorizationRequirement
{
}
```

This requirement represents the rule:

> A user can delete a quote only if they own it.

The requirement defines the condition. It does not implement the checking logic itself.

### 5. What is AuthorizationHandler?

An `AuthorizationHandler` contains the logic to evaluate a requirement.

We created:

**QuoteOwnerAuthorizationHandler.cs**

```csharp
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using QuotesApi.Models;

namespace QuotesApi.Authorization;

public sealed class QuoteOwnerAuthorizationHandler
    : AuthorizationHandler<QuoteOwnerRequirement, Quote>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        QuoteOwnerRequirement requirement,
        Quote resource)
    {
        var userId = context.User
            .FindFirst(ClaimTypes.NameIdentifier)?.Value;

        if (!string.IsNullOrWhiteSpace(userId)
            && !string.IsNullOrWhiteSpace(resource.OwnerId)
            && string.Equals(
                userId,
                resource.OwnerId,
                StringComparison.Ordinal))
        {
            context.Succeed(requirement);
        }

        return Task.CompletedTask;
    }
}
```

**Important concepts:**

- `context.User` – Currently authenticated user.
- `resource` – The quote being accessed.
- `resource.OwnerId` – ID of the quote owner.
- `context.Succeed(requirement)` – Marks the requirement as satisfied.
- If the IDs don't match, the requirement remains unsatisfied and authorization fails.

### 6. Dependency Injection Registration

We registered the custom handler in `Program.cs`:

```csharp
builder.Services.AddScoped<
    IAuthorizationHandler,
    QuoteOwnerAuthorizationHandler>();
```

This allows ASP.NET Core's authorization system to resolve the handler through Dependency Injection.

### 7. How We Applied Resource-Based Authorization

In the DELETE endpoint, we first retrieve the quote:

```csharp
var quote = await repository.GetByIdAsync(
    id, cancellationToken);

if (quote is null)
    return Results.NotFound();
```

Then we check ownership:

```csharp
var authorizationResult =
    await authorizationService.AuthorizeAsync(
        httpContext.User,
        quote,
        new QuoteOwnerRequirement());
```

If authorization fails:

```csharp
if (!authorizationResult.Succeeded)
    return Results.Forbid();
```

If authorization succeeds, the application proceeds with deletion.

**Important distinction:**

`.RequireAuthorization()` checks whether the request is authenticated.

`AuthorizeAsync()` checks whether the current user is allowed to access a particular resource.

### 8. OwnerId in the Quote Model

We added:

```csharp
public string OwnerId { get; set; } = string.Empty;
```

We also created and applied an EF Core migration.

When creating a quote, we extract the authenticated user's ID:

```csharp
var userId = httpContext.User
    .FindFirst(ClaimTypes.NameIdentifier)?.Value;
```

Then assign it:

```csharp
var quote = new Quote
{
    Author = request.Author.Trim(),
    Text = request.Text.Trim(),
    OwnerId = userId
};
```

This makes it possible to identify who owns each quote.

### 9. Automated Testing

We created an xUnit test project using ASP.NET Core TestServer.

We implemented:

- `TestAuthHandler.cs` – Simulates authenticated users and claims for tests.
- `FakeQuoteRepository.cs` – Provides in-memory quote storage.
- `QuoteAuthorizationTestHost.cs` – Configures the test server, authentication, authorization and dependencies.
- `QuoteClaimAuthorizationTests.cs` – Tests claim-based authorization.
- `QuoteOwnerAuthorizationTests.cs` – Tests ownership-based authorization.

The test authentication handler uses request headers:

```text
X-Test-User
X-Test-Scope
```

These are test-only headers. They do not replace production JWT authentication.

### 10. Test Results

Command:

```powershell
dotnet test .\day-3\piece2\QuotesApi.Tests\QuotesApi.Tests.csproj
```

All seven tests passed:

| Test scenario | Expected result |
|---|---:|
| POST with required scope | 200 |
| POST without required scope | 403 |
| POST without authentication | 401 |
| Owner deletes own quote | 204 |
| Non-owner deletes quote | 403 |
| Delete nonexistent quote | 404 |
| DELETE without authentication | 401 |

**Final result:**

```text
Test summary:
total: 7
failed: 0
succeeded: 7
skipped: 0

Build succeeded.
```

### 11. Important Things That Could Break Authorization

1. Missing claims in the JWT.
2. Incorrect claim name or claim value.
3. Incorrect `OwnerId` assignment when creating a quote.
4. Missing handler registration in Dependency Injection.
5. Forgetting to apply authorization to an endpoint.
6. Comparing the wrong user ID with the resource owner ID.

Never trust a user ID supplied directly in the request body for ownership. Derive it from the authenticated identity.

### 12. Interview Questions to Practice

**Q1. What is the difference between authentication and authorization?**

Authentication identifies the user. Authorization determines whether the user has permission to perform an operation.

**Q2. What is a claim?**

A claim is a piece of information about an authenticated user, such as their user ID, email or permission.

**Q3. What is policy-based authorization?**

It defines reusable authorization rules that endpoints can require before allowing access.

**Q4. What is IAuthorizationRequirement?**

It represents a condition that must be satisfied for authorization to succeed.

**Q5. What is AuthorizationHandler?**

It contains the logic that evaluates whether an authorization requirement is satisfied.

**Q6. What is resource-based authorization?**

It checks access using a particular resource. For example, checking whether the current user owns the quote they want to delete.

**Q7. What is the difference between 401 and 403?**

401 means the user is not authenticated. 403 means the user is authenticated but does not have permission.

**Q8. Why did we use a fake repository in tests?**

To test endpoint and authorization behaviour without depending on the actual database.

---

## Final Revision

Remember these five things:

1. Authentication identifies the user.
2. Claims contain information about the user.
3. Policies define authorization rules.
4. Requirements describe conditions; handlers evaluate them.
5. Resource-based authorization checks whether a user can access a particular resource.

**Day 3 takeaway:** We implemented claim-based and resource-based authorization in an ASP.NET Core API and verified both with seven automated tests.


# **Day 3 — Authorization policies and claims**

This task teaches you how to control **what an authenticated user is allowed to do** in your Quotes API.

The most important difference is:

- **Authentication:** Who are you?
- **Authorization:** What are you allowed to do?

For example, a user logs in successfully and receives a JWT. Authentication confirms their identity. But that does not automatically mean they can create, edit, or delete every quote.

Let's understand each concept step by step.

## **1. Authentication vs authorization**

Imagine your Quotes API has two users:

- Sahil: normal user
- Admin: administrator

Both users successfully log in.

| Question                                         | Concept        |
| ------------------------------------------------ | -------------- |
| Is this Sahil?                                   | Authentication |
| Is Sahil allowed to create a quote?              | Authorization  |
| Is Sahil allowed to delete another user's quote? | Authorization  |

**Important:** A valid JWT proves that the token passed authentication checks. It does not automatically grant permission to every endpoint.

## **2. What are claims?**

A claim is a small piece of information about a user or client, included in an identity or token.

For example, a JWT might contain:

```
{
  "sub": "user-123",
  "email": "sahil@example.com",
  "scope": "quotes.read quotes.write"
}
```

Here:

- `sub` identifies the user.
- `email` contains the user's email.
- `scope` describes the permissions granted to the client.

Think of claims as information written on an identity card.

For your Quotes API:

- `quotes.read` could allow reading quotes.
- `quotes.write` could allow creating or editing quotes.

The API reads these claims when deciding whether to allow a request.

**One important security point:** The API must validate the token's signature, issuer, audience and expiry before trusting its claims. Never trust claims just because they appear in a JWT.

## **3. What is an authorization policy?**

A policy is a named rule that decides whether a request is allowed.

For example:

`can-edit-quotes`

This policy means:

> The caller must have the `quotes.write` permission to edit quotes.

Your assignment gives this code:

```
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("can-edit-quotes", policy =>
        policy.RequireClaim("scope", "quotes.write"));
});
```

Let's break it down:

| Code                  | Meaning                              |
| --------------------- | ------------------------------------ |
| `AddAuthorization()`  | Enables authorization configuration. |
| `options.AddPolicy()` | Creates a named authorization rule.  |
| `"can-edit-quotes"`   | Name of the policy.                  |
| `RequireClaim()`      | Requires a particular claim.         |
| `"scope"`             | Name of the claim to check.          |
| `"quotes.write"`      | Required permission value.           |

In simple words:

**Only callers whose validated identity contains the required&#x20;**`scope`**&#x20;claim with the value&#x20;**`quotes.write`**&#x20;can pass this policy.**

## **4. How do you apply a policy to an endpoint?**

In a Minimal API, you can write:

```
app.MapPost("/api/quotes", CreateQuote)
   .RequireAuthorization("can-edit-quotes");
```

This means:

1. A client sends a POST request.
2. Authentication checks the JWT.
3. Authorization checks the `can-edit-quotes` policy.
4. If the policy passes, the endpoint executes.
5. If the user is authenticated but lacks the permission, the API returns `403 Forbidden`.

For comparison:

```
app.MapGet("/api/quotes", GetQuotes);
```

This GET endpoint has no authorization requirement attached in this example, so it remains public unless another rule or fallback policy protects it.

**Status codes to remember:**

- `401 Unauthorized`: The request has no valid authentication.
- `403 Forbidden`: The caller is authenticated but does not have the required permission.

## **5. Why use policies instead of checking roles directly?**

Your assignment says:

> Use policies, not roles directly.

First, understand what a role is.

A role is a label assigned to a user, such as:

- `admin`
- `manager`
- `customer`

You might write:

```
policy.RequireRole("admin");
```

This says only users with the `admin` role can pass.

But imagine your application later changes its permission system. Maybe a user who is not an admin should also be allowed to edit quotes.

If your code checks `admin` everywhere, you may need to change many places.

Instead, create a policy:

```
options.AddPolicy("can-edit-quotes", policy =>
    policy.RequireClaim("scope", "quotes.write"));
```

Now your endpoint only cares about the rule: `can-edit-quotes`.

You can change how that rule is satisfied without changing every endpoint.

| Role-based check                             | Policy-based check                      |
| -------------------------------------------- | --------------------------------------- |
| Checks a role such as `admin`                | Checks a named permission rule          |
| Ties access to a role name                   | Separates access rules from user labels |
| Can become difficult when permissions change | Easier to update centrally              |

**Important:** Roles are not inherently bad or insecure. Policies are useful because they let you express more flexible rules. A policy can also require a role using `RequireRole()`.

Also, `RequirePolicy()` in the assignment is informal wording. The actual APIs are:

- Minimal API: `.RequireAuthorization("can-edit-quotes")`
- Controller: `[Authorize(Policy = "can-edit-quotes")]`

## **6. What is a custom authorization requirement?**

So far, our policy checks a claim:

> Does the caller have `quotes.write`?

But sometimes checking claims is not enough.

Imagine this situation:

- Sahil creates quote number 10.
- Another user creates quote number 20.
- Sahil tries to delete quote number 20.

Both users might have the `quotes.write` permission.

But should Sahil be allowed to delete another user's quote?

Probably not.

The rule should be:

> A user can delete their own quote, but cannot delete another user's quote.

This is a custom authorization rule because the API needs to compare the current user's ID with the quote's owner ID.

Two important parts implement this rule.

### **A.&#x20;**`IAuthorizationRequirement`

This represents the rule that needs to be checked.

For example:

```
public class QuoteOwnerRequirement
    : IAuthorizationRequirement
{
}
```

Think of this as saying:

"We need to check whether the current user owns this quote."

It defines the requirement, but does not perform the check itself.

### **B.&#x20;**`AuthorizationHandler<T>`

This contains the actual logic that checks whether the requirement is satisfied.

Conceptually:

```
public class QuoteOwnerHandler
    : AuthorizationHandler<QuoteOwnerRequirement, Quote>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        QuoteOwnerRequirement requirement,
        Quote quote)
    {
        var userId = context.User.FindFirst("sub")?.Value;

        if (userId == quote.OwnerId.ToString())
        {
            context.Succeed(requirement);
        }

        return Task.CompletedTask;
    }
}
```

Understand the important parts:

| Code                        | Meaning                                   |
| --------------------------- | ----------------------------------------- |
| `AuthorizationHandler<...>` | Handler responsible for checking the rule |
| `context.User`              | Currently authenticated user              |
| `FindFirst("sub")`          | Reads the user's subject ID claim         |
| `quote.OwnerId`             | ID of the user who owns the quote         |
| `context.Succeed()`         | Marks the requirement as satisfied        |

This is an illustrative example. Your actual claim name and ID types must match your project.

If the IDs don't match, the handler does not call `Succeed()`, so authorization is not granted.

## **7. What does "inject services into the handler" mean?**

Your assignment says:

> Inject services into the handler — it's resolved from DI.

Remember Dependency Injection from Day 2?

Instead of manually creating an object using `new`, ASP.NET Core can provide its dependencies through the constructor.

For example:

```
public class QuoteOwnerHandler
    : AuthorizationHandler<QuoteOwnerRequirement, Quote>
{
    private readonly IUserService _userService;

    public QuoteOwnerHandler(IUserService userService)
    {
        _userService = userService;
    }

    // Authorization logic goes here
}
```

Here:

- `IUserService` is a dependency.
- The constructor receives it through DI.
- The handler can use it to retrieve user-related information.

Register the handler with DI:

```
builder.Services.AddScoped<
    IAuthorizationHandler,
    QuoteOwnerHandler>();
```

Now ASP.NET Core can create the handler and supply its dependencies when authorization runs.

Why is this useful?

Your authorization handler might need to check:

- Who owns a quote.
- Whether a user belongs to a particular organization.
- Whether a user has access to a particular resource.

It can use injected services to perform those checks.

## **8. How this connects to your Quotes API**

Your Day 3 implementation uses both types of authorization:

**Type 1 — Permission-based authorization**

Claim / policy

`can-edit-quotes`

Checks whether the authenticated caller has the required `quotes.write` scope.

**Type 2 — Ownership-based authorization**

Custom requirement / handler

`QuoteOwnerRequirement` and `QuoteOwnerHandler`

Checks whether the current user is allowed to modify a particular quote based on its owner.

Your authorization flow can look like this:

**Client sends request with JWT**

**Authentication**

Is the token valid? Who is the caller?

**Permission policy**

Does the caller have quotes.write?

**Ownership check**

Does the caller own this quote?

Allowed

**Perform the operation**

One technical detail: ownership is usually checked after loading the specific quote. For that reason, resource-based authorization often uses `IAuthorizationService.AuthorizeAsync()` with the loaded quote as the resource. A simple `.RequireAuthorization("can-edit-quotes")` checks the endpoint policy; it cannot automatically know which quote is being edited.

## **9. Common mistakes to avoid**

1. **Confusing authentication and authorization:** A valid login doesn't mean permission to perform every action.
2. **Trusting unvalidated claims:** Always validate the JWT before relying on its claims.
3. **Checking only the scope:** A user may have write permission but still not own the quote.
4. **Using the wrong claim name:** Your code might look for `scope`, but the actual token could contain a differently named claim such as `scp`. Check the real token and your claim mapping.
5. **Forgetting DI registration:** A custom handler must be registered so the framework can resolve it.
6. **Checking ownership using client input:** Don't trust an `OwnerId` supplied in the request body. Compare against the authenticated identity and the stored quote owner.

## **10. Interview questions**

**Q1. What is the difference between authentication and authorization?**

Authentication verifies identity. Authorization checks permissions.

**Q2. What is a claim?**

A claim is a piece of information about an identity, such as user ID, email or permission.

**Q3. What is an authorization policy?**

A named set of rules that determines whether a user can access a resource or perform an operation.

**Q4. Why use custom authorization handlers?**

When access depends on business rules that cannot be checked using simple claims or roles, such as quote ownership.

**Q5. What does&#x20;**`context.Succeed(requirement)`**&#x20;do?**

It tells ASP.NET Core that the particular authorization requirement has been satisfied.

## **11. What did you learn? What could break?**

**What I learned:**

- Authentication identifies the user; authorization checks their permissions.
- Claims contain information about the authenticated user.
- Policies define reusable authorization rules.
- Roles are one way to build policies, but policies can express more flexible rules.
- Custom handlers implement business-specific authorization.
- Dependency Injection provides services to authorization handlers.
- Ownership checks prevent users from modifying other users' data.

**What could break?**

- Wrong claim name or value could reject valid users.
- Missing policy registration could cause authorization configuration errors.
- Missing handler registration could prevent custom authorization from working.
- Incorrect ownership comparison could allow unauthorized access or block legitimate users.
- Checking only permissions without checking ownership could expose other users' data.

## **12. Quick revision quiz**

**Test your understanding**

5/5 answered

**1. A user has successfully logged in. Does that mean they can delete every quote?**

Yes

No, authorization must also be checked

Correct — Authentication confirms identity. Authorization decides what the user can do.

**2. What does RequireClaim("scope", "quotes.write") check?**

Whether the user has a password

Whether the required scope claim is present

Whether the user is an admin

Correct — It checks for the specified claim and value.

**3. Which component contains the actual custom authorization logic?**

IAuthorizationRequirement

AuthorizationHandler

DbContext

Incorrect — The requirement represents the rule; the handler evaluates it.

**4. Sahil has write permission but tries to delete another user's quote. What additional check is needed?**

Ownership check

Login check

Database migration

Correct — Permission alone does not prove that Sahil owns the quote.

**5. Why register a custom authorization handler with DI?**

To create JWTs

To let ASP.NET Core resolve the handler and its dependencies

To create database tables

Correct — DI creates the handler and injects its required services.

**Your score: 4/5**

Try again

Once you finish, we can walk through your actual `QuoteOwnerRequirement` and `QuoteOwnerHandler` code line by line so you understand exactly how your project implements this task.