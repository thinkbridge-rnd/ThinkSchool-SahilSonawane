using Dapper;
using MediatR;
using Microsoft.EntityFrameworkCore;
using QuotesApi.Data;

namespace QuotesApi.Features.Collections;

// READ side, Dapper version of GetCollectionDetails.
// Same read model (CollectionDetailsView), hand-written SQL.
public sealed record GetCollectionDetailsDapperQuery(int CollectionId)
    : IRequest<CollectionDetailsView?>;

public sealed class GetCollectionDetailsDapperHandler(AppDbContext db)
    : IRequestHandler<GetCollectionDetailsDapperQuery, CollectionDetailsView?>
{
    // Two SELECTs, sent in ONE round trip.
    private const string Sql = """
        SELECT c.Id,
               c.Name,
               (SELECT COUNT(*) FROM CollectionItems ci WHERE ci.CollectionId = c.Id) AS ItemCount
        FROM Collections c
        WHERE c.Id = @id;

        SELECT q.Id AS QuoteId,
               q.Author,
               q.Text,
               ci.AddedAt
        FROM CollectionItems ci
        INNER JOIN Quotes q ON q.Id = ci.QuoteId
        WHERE ci.CollectionId = @id
        ORDER BY ci.AddedAt, ci.QuoteId;
        """;

    public async Task<CollectionDetailsView?> Handle(
        GetCollectionDetailsDapperQuery query,
        CancellationToken cancellationToken)
    {
        // Borrow EF's connection: same connection string, same pool.
        var connection = db.Database.GetDbConnection();

        using var grid = await connection.QueryMultipleAsync(new CommandDefinition(
            Sql,
            new { id = query.CollectionId },
            cancellationToken: cancellationToken));

        var header = await grid.ReadSingleOrDefaultAsync<CollectionHeader>();
        if (header is null)
            return null;

        var quotes = (await grid.ReadAsync<CollectionQuoteView>()).ToList();

        return new CollectionDetailsView(header.Id, header.Name, header.ItemCount, quotes);
    }

    private sealed record CollectionHeader(int Id, string Name, int ItemCount);
}