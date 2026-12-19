using MediatR;
using QuotesApi.Models;
using QuotesApi.Repositories;

namespace QuotesApi.Features.Collections;

// WRITE side (command): add a quote to a collection.
public sealed record AddQuoteToCollectionCommand(int CollectionId, int QuoteId)
    : IRequest<AddQuoteToCollectionResult>;

public enum AddQuoteToCollectionStatus
{
    Added,
    CollectionNotFound,
    QuoteNotFound,
    InvalidQuoteId,
    RuleViolated
}

public sealed record AddQuoteToCollectionResult(
    AddQuoteToCollectionStatus Status,
    Collection? Collection = null,
    string? Error = null);

public sealed class AddQuoteToCollectionHandler(
    ICollectionRepository collections,
    IQuoteRepository quotes)
    : IRequestHandler<AddQuoteToCollectionCommand, AddQuoteToCollectionResult>
{
    public async Task<AddQuoteToCollectionResult> Handle(
        AddQuoteToCollectionCommand command,
        CancellationToken cancellationToken)
    {
        var collection = await collections.GetByIdAsync(command.CollectionId, cancellationToken);
        if (collection is null)
            return new(AddQuoteToCollectionStatus.CollectionNotFound);

        var quote = await quotes.GetByIdAsync(command.QuoteId, cancellationToken);
        if (quote is null)
            return new(AddQuoteToCollectionStatus.QuoteNotFound);

        try
        {
            // The business rules live in the aggregate, not here.
            collection.AddItem(command.QuoteId);
        }
        catch (ArgumentException exception)
        {
            return new(AddQuoteToCollectionStatus.InvalidQuoteId, Error: exception.Message);
        }
        catch (InvalidOperationException exception)
        {
            return new(AddQuoteToCollectionStatus.RuleViolated, Error: exception.Message);
        }

        await collections.UpdateAsync(collection, cancellationToken);

        return new(AddQuoteToCollectionStatus.Added, collection);
    }
}