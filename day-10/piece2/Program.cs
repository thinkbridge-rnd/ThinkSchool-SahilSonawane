using TrackingLab.Data;
using TrackingLab.Dtos;

var factory = new TrackingLabDbContextFactory();
var category = "tech";
var minLikes = 990;


// Step 1: BEFORE. Whole entities: EF fetches every column.
Console.WriteLine("=== Step 1: BEFORE - whole entities ===");

using (var db = factory.CreateDbContext(args))
{
    var quotes = db.Quotes
        .Where(q => q.Category == category)
        .OrderByDescending(q => q.Likes)
        .Take(10)
        .ToList();

    Console.WriteLine($"Rows: {quotes.Count}, first: {quotes[0].Author} ({quotes[0].Likes} likes)");
}


// Step 2: AFTER. Projection to a DTO: EF fetches only the columns the DTO uses.
Console.WriteLine();
Console.WriteLine("=== Step 2: AFTER - projection to DTO ===");

using (var db = factory.CreateDbContext(args))
{
    var quotes = db.Quotes
        .Where(q => q.Category == category)
        .OrderByDescending(q => q.Likes)
        .Take(10)
        .Select(q => new QuoteSummaryDto
        {
            Id = q.Id,
            Author = q.Author,
            Likes = q.Likes
        })
        .ToList();

    Console.WriteLine($"Rows: {quotes.Count}, first: {quotes[0].Author} ({quotes[0].Likes} likes)");
}


// Step 3a: BAD. AsEnumerable() too early: the filter runs in C#, not in SQL.
Console.WriteLine();
Console.WriteLine("=== Step 3a: BAD - filter runs in C# ===");

using (var db = factory.CreateDbContext(args))
{
    var popular = db.Quotes
        .AsEnumerable()                  // everything after this line runs in C#
        .Where(q => q.Likes > minLikes)
        .ToList();

    Console.WriteLine($"Matches: {popular.Count}, rows loaded into C#: {db.ChangeTracker.Entries().Count()}");
}


// Step 3b: FIXED. The same filter, before anything runs, so it goes into the SQL.
Console.WriteLine();
Console.WriteLine("=== Step 3b: FIXED - filter runs in SQL ===");

using (var db = factory.CreateDbContext(args))
{
    var popular = db.Quotes
        .Where(q => q.Likes > minLikes)
        .ToList();

    Console.WriteLine($"Matches: {popular.Count}, rows loaded into C#: {db.ChangeTracker.Entries().Count()}");
}