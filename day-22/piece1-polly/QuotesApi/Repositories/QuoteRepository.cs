
using Microsoft.EntityFrameworkCore;
using QuotesApi.Data;
using QuotesApi.Models;
using System.Text.Json;
using QuotesApi.BackgroundJobs;
using Microsoft.Extensions.Caching.Hybrid;

namespace QuotesApi.Repositories;

public class QuoteRepository(AppDbContext dbContext, HybridCache cache)
    : IQuoteRepository
{

    // cache key:-
    private static string CacheKey(int id) => $"quote:{id}";

    public async Task<IReadOnlyList<Quote>> GetPagedAsync(
        int page,
        int size,
        CancellationToken cancellationToken)
    {
        return await dbContext.Quotes
            .AsNoTracking()
            .OrderBy(q => q.Id)
            .Skip((page - 1) * size)
            .Take(size)
            .ToListAsync(cancellationToken);
    }


    // checks memeory -> redis.
    // Runs the sql query only on miss
    // simultaneous misses for the same id -> share one query.
    public async Task<Quote?> GetByIdAsync(
        int id,
        CancellationToken cancellationToken)
    {
        // return await dbContext.Quotes
        //     .AsNoTracking()
        //     .FirstOrDefaultAsync(
        //         q => q.Id == id,
        //         cancellationToken);

            return await cache.GetOrCreateAsync(
            CacheKey(id),
            async token => await dbContext.Quotes
                .AsNoTracking()
                .FirstOrDefaultAsync(q => q.Id == id, token),
            cancellationToken: cancellationToken);

        // return await cache.GetOrCreateAsync(
        //     CacheKey(id),
        //     async token =>
        //     {
        //         await Task.Delay(500, token);                     // TEMPORARY
        //         Console.WriteLine($"SQL query for quote {id}");   // TEMPORARY
        //         return await dbContext.Quotes
        //             .AsNoTracking()
        //             .FirstOrDefaultAsync(q => q.Id == id, token);
        //     },
        //     cancellationToken: cancellationToken);

        
    }

    public async Task<IReadOnlyList<Quote>> GetByIdsAsync(
        IReadOnlyCollection<int> ids,
        CancellationToken cancellationToken)
    {
        if (ids.Count == 0)
            return [];

        return await dbContext.Quotes
            .AsNoTracking()
            .Where(q => ids.Contains(q.Id))
            .ToListAsync(cancellationToken);
    }

    // public async Task<Quote> AddAsync(
    //     Quote quote,
    //     CancellationToken cancellationToken)
    // {
    //     dbContext.Quotes.Add(quote);

    //     await dbContext.SaveChangesAsync(cancellationToken);

    //     return quote;
    // }


        // Saves the quote and its event together: both are stored, or neither is.
    public async Task<Quote> AddAsync(
        Quote quote,
        CancellationToken cancellationToken)
    {
        await using var transaction =
            await dbContext.Database.BeginTransactionAsync(cancellationToken);

        // First save: SQL Server creates quote.Id, which the event needs.
        dbContext.Quotes.Add(quote);
        await dbContext.SaveChangesAsync(cancellationToken);

        // Second save: the event, waiting to be published by the relay.
        dbContext.OutboxMessages.Add(new OutboxMessage
        {
            QuoteId = quote.Id,
            Payload = JsonSerializer.Serialize(
                new QuoteCreatedEvent(quote.Id, quote.OwnerId)),
            CreatedAtUtc = DateTime.UtcNow
        });
        await dbContext.SaveChangesAsync(cancellationToken);

        // Until this line, nothing is permanent. A crash before it undoes both.
        await transaction.CommitAsync(cancellationToken);

     // Someone may have asked for this id earlier and cached "not found".
        await cache.RemoveAsync(CacheKey(quote.Id), CancellationToken.None);

        return quote;
    }

    public async Task<bool> DeleteAsync(
        int id,
        CancellationToken cancellationToken)
    {
        var quote = await dbContext.Quotes
            .FirstOrDefaultAsync(
                q => q.Id == id,
                cancellationToken);

        if (quote is null)
            return false;

        dbContext.Quotes.Remove(quote);

        await dbContext.SaveChangesAsync(cancellationToken);

        await cache.RemoveAsync(CacheKey(id), CancellationToken.None);

        return true;
    }
}
