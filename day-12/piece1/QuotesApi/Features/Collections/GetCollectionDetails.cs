using MediatR;
using Microsoft.EntityFrameworkCore;
using QuotesApi.Data;

namespace QuotesApi.Features.Collections;

// READ side (query): everything the "collection page" shows, in one query.
// No aggregate, no rules, no tracking: just a projection shaped for the screen.
public sealed record GetCollectionDetailsQuery(int CollectionId)
    : IRequest<CollectionDetailsView?>;

// The read model: denormalized. Each item already carries the quote's
// author and text, which live in another table in the write model.
public sealed record CollectionDetailsView(
    int Id,
    string Name,
    int ItemCount,
    List<CollectionQuoteView> Quotes);

public sealed record CollectionQuoteView(
    int QuoteId,
    string Author,
    string Text,
    DateTime AddedAt);

public sealed class GetCollectionDetailsHandler(AppDbContext db)
    : IRequestHandler<GetCollectionDetailsQuery, CollectionDetailsView?>
{
    public Task<CollectionDetailsView?> Handle(
        GetCollectionDetailsQuery query,
        CancellationToken cancellationToken)
    {
        return db.Collections
            .AsNoTracking()
            .Where(c => c.Id == query.CollectionId)
            .Select(c => new CollectionDetailsView(
                c.Id,
                c.Name,
                c.Items.Count(),
                c.Items
                    .Join(db.Quotes,
                        item => item.QuoteId,
                        quote => quote.Id,
                        (item, quote) => new { item, quote })
                    .OrderBy(x => x.item.AddedAt)
                    .ThenBy(x => x.item.QuoteId)
                    .Select(x => new CollectionQuoteView(
                        x.quote.Id,
                        x.quote.Author,
                        x.quote.Text,
                        x.item.AddedAt))
                    .ToList()))
            .SingleOrDefaultAsync(cancellationToken);
    }
}