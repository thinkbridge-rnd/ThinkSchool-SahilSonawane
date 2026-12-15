using CodeFirstLab.Data;
using CodeFirstLab.Models;
using Microsoft.EntityFrameworkCore;

// What this program does, after "dotnet ef database update" has created the tables:
//   1. Seeds the same 12 authors / 33 quotes as day-7/piece1/sql/02-seed.sql, using EF
//   2. Answers the Task 1 question with LINQ, and prints the SQL EF generated
//   3. Answers it again with the hand-written CTE from Task 1, run through EF

await using var db = new LabDbContext(LabDbContextFactory.CreateOptions());

// The tables come from migrations, which you run yourself. Stop if any are missing.
if (!db.Database.GetMigrations().Any())
{
    Console.WriteLine("No migrations yet. Run 'dotnet ef migrations add InitialCreate' first.");
    return;
}

var pending = (await db.Database.GetPendingMigrationsAsync()).ToList();
if (pending.Count > 0)
{
    Console.WriteLine($"Pending migrations: {string.Join(", ", pending)}");
    Console.WriteLine("Run 'dotnet ef database update' first, then run this again.");
    return;
}

// ---------------------------------------------------------------------------
// 1. Seed (only when the tables are empty)
// ---------------------------------------------------------------------------
if (!await db.Authors.AnyAsync())
{
    string[] names =
    [
        "Ada Brooks", "Bilal Khan", "Chen Wei", "Diya Patel", "Elena Rossi", "Farid Haddad",
        "Grace Okafor", "Hiro Tanaka", "Isla Murphy", "Jonas Berg", "Kavya Rao",
        "Liam Novak" // zero quotes on purpose
    ];

    // No SQL: create objects, Add them, SaveChanges. EF writes the INSERTs.
    var authors = names.Select(n => new Author { Name = n }).ToDictionary(a => a.Name);
    db.Authors.AddRange(authors.Values);
    await db.SaveChangesAsync();

    (string Author, string Text, string CreatedAt)[] quotes =
    [
        ("Ada Brooks",   "Ship the small thing today; polish it tomorrow.",           "2026-12-12T09:00:00"),
        ("Ada Brooks",   "A clear name saves an hour of comments.",                   "2026-03-04T10:00:00"),
        ("Ada Brooks",   "Measure first, then argue.",                                "2026-05-18T14:30:00"),
        ("Ada Brooks",   "The bug is usually one layer below where you are looking.", "2026-07-22T08:15:00"),
        ("Ada Brooks",   "Write the test you wish you had last week.",                "2026-09-09T16:45:00"),
        ("Ada Brooks",   "Simple is a decision, not an accident.",                    "2026-11-01T11:00:00"),
        ("Bilal Khan",   "Good logs answer questions you have not asked yet.",        "2026-01-15T09:00:00"),
        ("Bilal Khan",   "Every retry needs a limit.",                                "2026-04-02T13:00:00"),
        ("Bilal Khan",   "Read the error message twice before searching it.",         "2026-06-20T10:30:00"),
        ("Bilal Khan",   "Cache what is expensive, not what is easy.",                "2026-10-05T17:00:00"),
        ("Bilal Khan",   "Deploy on a Tuesday, not a Friday.",                        "2026-12-08T12:00:00"),
        ("Chen Wei",     "An index is a promise about how you will read.",            "2026-02-11T09:45:00"),
        ("Chen Wei",     "Name the join before you write it.",                        "2026-12-11T15:20:00"),
        ("Chen Wei",     "Rows you did not ask for still cost you.",                  "2026-05-30T11:10:00"),
        ("Chen Wei",     "A plan you cannot explain is a plan you cannot trust.",     "2026-08-14T09:00:00"),
        ("Chen Wei",     "Fewer round trips beat faster round trips.",                "2026-10-28T14:00:00"),
        ("Diya Patel",   "Defaults are decisions someone else made for you.",         "2026-03-21T08:00:00"),
        ("Diya Patel",   "Make the wrong thing hard to do.",                          "2026-09-30T19:00:00"),
        ("Diya Patel",   "Two clocks never agree; pick one.",                         "2026-12-10T08:00:00"),
        ("Diya Patel",   "When timestamps tie, decide who wins on purpose.",          "2026-12-10T08:00:00"),
        ("Elena Rossi",  "Start with the question the report must answer.",           "2026-01-08T10:00:00"),
        ("Elena Rossi",  "Totals that do not add up are a join problem.",             "2026-06-06T12:00:00"),
        ("Elena Rossi",  "Filter early, join late.",                                  "2026-11-19T09:30:00"),
        ("Farid Haddad", "Secrets belong in a vault, not in a repo.",                 "2026-02-27T16:00:00"),
        ("Farid Haddad", "Least privilege is a habit, not a setting.",                "2026-12-03T10:15:00"),
        ("Farid Haddad", "Rotate keys before you have to.",                           "2026-07-07T07:07:00"),
        ("Grace Okafor", "Small pull requests get real reviews.",                     "2026-04-25T11:00:00"),
        ("Grace Okafor", "Leave the code a little clearer than you found it.",        "2026-11-27T15:45:00"),
        ("Hiro Tanaka",  "Timeouts are features.",                                    "2026-09-12T13:30:00"),
        ("Hiro Tanaka",  "Every queue needs someone watching its length.",            "2026-05-05T09:00:00"),
        ("Isla Murphy",  "Document the why; the code already shows the what.",        "2026-10-10T10:10:00"),
        ("Jonas Berg",   "Backups you have not restored are only hopes.",             "2026-08-01T08:30:00"),
        ("Kavya Rao",    "Ask what happens when the list is empty.",                  "2026-11-11T11:11:00"),
    ];

    // One SaveChanges per quote so the Ids follow this list exactly (Diya's
    // timestamp tie is decided by the higher Id). Slower, but only 33 rows.
    foreach (var (author, text, createdAt) in quotes)
    {
        db.Quotes.Add(new Quote
        {
            Author = authors[author],
            Text = text,
            CreatedAt = DateTime.Parse(createdAt)
        });
        await db.SaveChangesAsync();
    }

    Console.WriteLine($"Seeded {authors.Count} authors and {quotes.Length} quotes.\n");
}

// ---------------------------------------------------------------------------
// 2. The Task 1 question in LINQ: each author, quote count, most recent quote
// ---------------------------------------------------------------------------
var linqQuery = db.Authors
    .Select(a => new
    {
        AuthorId = a.Id,
        Author = a.Name,
        QuoteCount = a.Quotes.Count(),
        MostRecentQuote = a.Quotes
            .OrderByDescending(q => q.CreatedAt).ThenByDescending(q => q.Id)
            .Select(q => q.Text)
            .FirstOrDefault()
    })
    .OrderByDescending(x => x.QuoteCount).ThenBy(x => x.Author)
    .Take(10);

Console.WriteLine("=== SQL that EF generated from the LINQ query ===");
Console.WriteLine(linqQuery.ToQueryString());
Console.WriteLine();

Console.WriteLine("=== LINQ result ===");
foreach (var row in await linqQuery.ToListAsync())
    Console.WriteLine($"{row.AuthorId}|{row.Author}|{row.QuoteCount}|{row.MostRecentQuote}");
Console.WriteLine();

// ---------------------------------------------------------------------------
// 3. The same question with the hand-written CTE from Task 1, run through EF.
//    SqlQueryRaw maps each column to the property with the same name.
// ---------------------------------------------------------------------------
const string cteSql = """
    WITH QuoteCounts AS
    (
        SELECT AuthorId, COUNT(*) AS QuoteCount
        FROM dbo.Quotes
        GROUP BY AuthorId
    ),
    LatestQuotes AS
    (
        SELECT AuthorId, Text, CreatedAt,
               ROW_NUMBER() OVER (PARTITION BY AuthorId
                                  ORDER BY CreatedAt DESC, Id DESC) AS rn
        FROM dbo.Quotes
    )
    SELECT TOP (10)
           a.Id                      AS AuthorId,
           a.Name                    AS Author,
           COALESCE(c.QuoteCount, 0) AS QuoteCount,
           l.Text                    AS MostRecentQuote,
           l.CreatedAt               AS MostRecentAt
    FROM dbo.Authors AS a
    LEFT JOIN QuoteCounts  AS c ON c.AuthorId = a.Id
    LEFT JOIN LatestQuotes AS l ON l.AuthorId = a.Id AND l.rn = 1
    ORDER BY QuoteCount DESC, a.Name
    """;

Console.WriteLine("=== Raw CTE result (SqlQueryRaw) ===");
foreach (var row in await db.Database.SqlQueryRaw<AuthorSummaryRow>(cteSql).ToListAsync())
    Console.WriteLine($"{row.AuthorId}|{row.Author}|{row.QuoteCount}|{row.MostRecentQuote}|{row.MostRecentAt:yyyy-MM-dd HH:mm}");

// The shape of one row of the CTE result. Property names = column names.
// Not a table: it is never added to the DbContext, so no migration creates it.
public sealed class AuthorSummaryRow
{
    public int AuthorId { get; init; }
    public string Author { get; init; } = string.Empty;
    public int QuoteCount { get; init; }
    public string? MostRecentQuote { get; init; }
    public DateTime? MostRecentAt { get; init; }
}
