using Microsoft.EntityFrameworkCore;
using QuotesApi.Data;

namespace QuotesApi.Extensions;

// Day 11 Task 2: the fixed version of the slow endpoint.
// One query: SQL Server groups, counts and picks the latest 3 per author.
public static class AuthorEndpointExtensions
{
    public static IEndpointRouteBuilder MapAuthorEndpoints(this IEndpointRouteBuilder app)
    {
        // GET /api/authors/summary
        app.MapGet("/api/authors/summary", async (
            AppDbContext db,
            CancellationToken cancellationToken) =>
        {
            var summary = await db.Quotes
                .GroupBy(q => q.Author)
                .OrderBy(g => g.Key)
                .Select(g => new AuthorSummary(
                    g.Key,
                    g.Count(),
                    g.OrderByDescending(q => q.Id)
                     .Take(3)
                     .Select(q => q.Text)
                     .ToList()))
                .ToListAsync(cancellationToken);

            return Results.Ok(summary);
        });

        return app;
    }

    public sealed record AuthorSummary(string Author, int QuoteCount, List<string> LatestQuotes);
}