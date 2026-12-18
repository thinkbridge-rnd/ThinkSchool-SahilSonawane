using Microsoft.EntityFrameworkCore;
using QuotesApi.Data;

namespace QuotesApi.Extensions;

// DELIBERATELY SLOW (Day 11): N+1 queries on a column with no index.
public static class AuthorEndpointExtensions
{
    public static IEndpointRouteBuilder MapAuthorEndpoints(this IEndpointRouteBuilder app)
    {
        // GET /api/authors/summary
        app.MapGet("/api/authors/summary", async (
            AppDbContext db,
            CancellationToken cancellationToken) =>
        {
            // Query 1: the list of distinct authors.
            var authors = await db.Quotes
                .Select(q => q.Author)
                .Distinct()
                .OrderBy(a => a)
                .ToListAsync(cancellationToken);

            var summary = new List<AuthorSummary>();

            // Queries 2..N+1: one query PER author (the N+1).
            // Author has no index, so each query scans the whole Quotes table.
            foreach (var author in authors)
            {
                var quotes = await db.Quotes
                    .Where(q => q.Author == author)
                    .ToListAsync(cancellationToken);

                summary.Add(new AuthorSummary(
                    author,
                    quotes.Count,
                    quotes.OrderByDescending(q => q.Id)
                          .Take(3)
                          .Select(q => q.Text)
                          .ToList()));
            }

            return Results.Ok(summary);
        });

        return app;
    }

    public sealed record AuthorSummary(string Author, int QuoteCount, List<string> LatestQuotes);
}