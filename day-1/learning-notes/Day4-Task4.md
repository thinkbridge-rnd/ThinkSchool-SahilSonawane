This task introduces an important software design concept called **Domain-Driven Design (DDD)**.

The main goal is to move business rules into the objects that own the data, instead of making every API endpoint or service responsible for checking those rules.

Let's understand each term using simple examples from your Quotes API project.

# **1. Anemic model vs Rich domain model**

First, understand the main difference.

## **Anemic domain model**

An anemic model is an object that mostly stores data but does not contain business rules.

For example:

```
public class QuoteCollection
{
    public int Id { get; set; }
    public string Name { get; set; }
    public List<Quote> Quotes { get; set; }
}
```

Suppose a collection can contain a maximum of 50 quotes.

With an anemic model, the API endpoint or service might check that rule:

```
if (collection.Quotes.Count >= 50)
{
    return Results.BadRequest("Collection is full");
}

collection.Quotes.Add(quote);
```

**Problem:** If another developer adds a quote somewhere else and forgets this check, the business rule can be broken.

## **Rich domain model**

A rich domain model contains both data and the business rules related to that data.

For example:

```
public class QuoteCollection
{
    private readonly List<Quote> _quotes = new();

    public IReadOnlyCollection<Quote> Quotes => _quotes;

    public void AddQuote(Quote quote)
    {
        if (_quotes.Count >= 50)
        {
            throw new InvalidOperationException(
                "A collection cannot contain more than 50 quotes.");
        }

        _quotes.Add(quote);
    }
}
```

Now the collection itself checks its rule.

Even if another part of the application wants to add a quote, it must go through `AddQuote()`.

**The main difference**

Anemic

**Data only**

Caller checks the rules.

Rich

**Data + behavior**

Model enforces its rules.

**Remember:** A rich model protects its own business rules. Callers should not have to remember every rule themselves.

# **2. Entity**

An entity is an object that has its own identity.

Think about two students:

| Student ID | Name  |
| ---------- | ----- |
| 101        | Rahul |
| 102        | Rahul |

Both students have the same name, but they are different students because their IDs are different.

That is the idea of an entity.

In your Quotes API, imagine two quotes:

```
var quote1 = new Quote
{
    Id = 1,
    Text = "Keep learning"
};

var quote2 = new Quote
{
    Id = 2,
    Text = "Keep learning"
};
```

The text is identical, but the IDs are different.

Therefore, they represent two different entities.

**Important entity characteristics:**

- Has a unique identity, usually an ID.
- Can change its properties over time.
- Its identity remains the same even when its properties change.
- Two entities with identical data can still be different entities.

**Interview question: What is an entity?**

An entity is an object identified by its unique identity rather than by its property values. Its properties can change, but its identity remains the same.

# **3. Value Object**

A value object is an object defined by its values, not by an ID.

Imagine this address:

```
City: Pune
State: Maharashtra
Country: India
```

Now imagine another address with exactly the same values.

Both addresses represent the same value, even if they are two separate objects in memory.

Example:

```
public record Address(
    string City,
    string State,
    string Country
);
```

Usage:

```
var address1 = new Address(
    "Pune", "Maharashtra", "India");

var address2 = new Address(
    "Pune", "Maharashtra", "India");

Console.WriteLine(address1 == address2); // True
```

Because both have identical values, they are equal.

**Important value object characteristics:**

- No independent identity is needed.
- Equality depends on its values.
- Should be immutable: once created, its values should not change.
- Can contain validation rules.

Other examples:

| Value object | What it represents      |
| ------------ | ----------------------- |
| Money        | Amount and currency     |
| Address      | City, state, country    |
| EmailAddress | A valid email address   |
| DateRange    | Start date and end date |

### **Why should a value object be immutable?**

Imagine creating a Money object with ₹500.

If another part of the application can unexpectedly change it to ₹1000, it can cause incorrect calculations.

Instead, create a new Money object when the amount changes.

**Interview question: Entity vs Value Object?**

| Entity                     | Value Object             |
| -------------------------- | ------------------------ |
| Has identity               | No independent identity  |
| Equality based on identity | Equality based on values |
| Can be mutable             | Should be immutable      |
| Example: Quote             | Example: Money           |

# **4. Aggregate Root**

This is one of the most important concepts in this task.

An aggregate is a group of related objects that must follow certain business rules together.

An **aggregate root** is the main entity through which other objects in that group are accessed and modified.

Imagine a quote collection:

**QuoteCollection**

Aggregate Root

Controls the collection's business rules

**Quote 1**

Child entity

**Quote 2**

Child entity

Conceptual example of one aggregate.

Suppose these are the rules:

- A collection must have a valid name.
- A collection cannot contain more than 50 quotes.
- A quote must not be added twice.

The `QuoteCollection` aggregate root should enforce these rules.

For example:

```
public void AddQuote(Quote quote)
{
    if (_quotes.Count >= 50)
        throw new InvalidOperationException("Collection is full.");

    if (_quotes.Any(q => q.Id == quote.Id))
        throw new InvalidOperationException("Quote already exists.");

    _quotes.Add(quote);
}
```

Instead of allowing other classes to modify the internal list directly, they must call `AddQuote()`.

### **What does consistency boundary mean?**

A consistency boundary means that the aggregate protects its business rules whenever an operation changes its internal state.

For example:

- Before adding a quote, check the maximum limit.
- If the limit is reached, reject the operation.
- If the operation succeeds, the collection remains valid.

The aggregate should never be left in an invalid state by one of its own operations.

**Interview question: Why do we need an aggregate root?**

An aggregate root controls access to related objects and ensures business rules are followed. It prevents external code from directly changing internal objects and breaking consistency.

# **5. Repository**

A repository is responsible for retrieving and saving aggregate roots.

Think of it as a bridge between your application and the database.

For example:

```
public interface IQuoteCollectionRepository
{
    Task<QuoteCollection?> GetByIdAsync(
        int id,
        CancellationToken cancellationToken);

    Task AddAsync(
        QuoteCollection collection,
        CancellationToken cancellationToken);

    Task SaveChangesAsync(
        CancellationToken cancellationToken);
}
```

The application uses this repository instead of directly writing database queries everywhere.

Example usage:

```
var collection = await repository.GetByIdAsync(
    collectionId,
    cancellationToken);

collection?.AddQuote(quote);

await repository.SaveChangesAsync(cancellationToken);
```

Notice something important:

- Repository retrieves the aggregate.
- Aggregate root enforces the business rules.
- Repository saves the changes.

The repository does not replace the aggregate's business logic.

## **Why one repository per aggregate root?**

Suppose you have this structure:

```
QuoteCollection (Aggregate Root)
    |
    |-- Quote
    |-- Quote
    |-- Quote
```

You generally create one repository for `QuoteCollection`, not separate repositories for every quote inside that aggregate.

Why?

Because the collection controls how its quotes are changed.

External code should retrieve and modify quotes through the collection.

**Interview question: What is a repository?**

A repository is an abstraction that provides methods to retrieve and persist aggregate roots without exposing database implementation details to the application layer.

# **6. Important interview concepts to remember**

| Concept        | Simple interview explanation                                                               |
| -------------- | ------------------------------------------------------------------------------------------ |
| DDD            | A software design approach that models the application around business concepts and rules. |
| Anemic model   | A model that mostly contains data, while business logic is handled elsewhere.              |
| Rich model     | A model that contains data and enforces its own business rules.                            |
| Entity         | An object identified by its unique ID.                                                     |
| Value object   | An object whose identity comes from its values.                                            |
| Immutability   | An object's state cannot be changed after creation.                                        |
| Aggregate      | A group of related objects treated as one consistency boundary.                            |
| Aggregate root | The main entity that controls access to an aggregate.                                      |
| Invariant      | A business rule that must always remain true.                                              |
| Repository     | An abstraction for retrieving and saving aggregate roots.                                  |

## **7. How these concepts work together**

Let's connect everything using a single example.

A user creates a quote collection.

1. The API receives the request.
2. The repository retrieves or creates the `QuoteCollection` aggregate.
3. The collection validates its own business rules.
4. It uses its child entities and value objects as needed.
5. If the operation is valid, the repository saves the aggregate to the database.
6. If a rule is violated, the operation is rejected.

The key idea is:

**Who is responsible for what?**

- Entity: Maintains identity and entity behavior.
- Value Object: Represents an immutable value.
- Aggregate Root: Protects business rules.
- Repository: Retrieves and saves aggregates.
- API/Service: Coordinates the operation.

## **8. Quick knowledge check**

Try answering these in your own words. Don't worry about perfect English.

**Check your understanding**

0/4 answered

**1. Two Quote objects have the same text but different IDs. Are they the same entity?**

Yes, because their text is identical.

No, because their IDs are different.

**2. Two Address objects have exactly the same values. What are they?**

Equal value objects

Different entities

**3. Where should the maximum 50 quotes rule be enforced in a rich domain model?**

Only in the API endpoint

Inside the QuoteCollection aggregate root

**4. What does a repository mainly do?**

Enforces every business rule

Retrieves and saves aggregate roots

Check answers

**One important note before implementation:** These are the concepts from the task description, not yet a review of your actual code. Your existing Quotes API already has a collection aggregate with rules such as collection-name validation, a maximum of 50 quotes, and duplicate quote prevention. We'll use that implementation as our reference rather than rebuilding it unnecessarily.

Next, share the remaining Day 1 Task 4 instructions if there are more details, or tell me when you're ready to inspect the actual implementation.