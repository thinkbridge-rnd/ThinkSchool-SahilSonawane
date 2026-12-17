using Microsoft.EntityFrameworkCore;
using TrackingLab.Data;
using System.Diagnostics;


var factory = new TrackingLabDbContextFactory();


// Step 1: check the connection and the table

using (var db = factory.CreateDbContext(args))
{
    Console.WriteLine($"Quotes: {db.Quotes.Count()}");
}


// Step 2a: TRACKING query (the default)
Console.WriteLine();
Console.WriteLine("=== Step 2a: tracking query ===");

using (var db = factory.CreateDbContext(args))
{
    var quotes = db.Quotes.OrderBy(q => q.Id).Take(5).ToList();
    var first = quotes[0];

    Console.WriteLine($"Rows returned:          {quotes.Count}");
    Console.WriteLine($"Entities being tracked: {db.ChangeTracker.Entries().Count()}");
    Console.WriteLine($"Quote {first.Id} state before edit: {db.Entry(first).State}");

    first.Likes++;   // change it in memory only

    Console.WriteLine($"Quote {first.Id} state after edit:  {db.Entry(first).State}");
    Console.WriteLine($"Context has changes to save: {db.ChangeTracker.HasChanges()}");
}


// Step 2b: NO-TRACKING query

Console.WriteLine();
Console.WriteLine("=== Step 2b: AsNoTracking query ===");

using (var db = factory.CreateDbContext(args))
{
    var quotes = db.Quotes.AsNoTracking().OrderBy(q => q.Id).Take(5).ToList();
    var first = quotes[0];

    Console.WriteLine($"Rows returned:          {quotes.Count}");
    Console.WriteLine($"Entities being tracked: {db.ChangeTracker.Entries().Count()}");
    Console.WriteLine($"Quote {first.Id} state before edit: {db.Entry(first).State}");

    first.Likes++;   // change it in memory only

    Console.WriteLine($"Quote {first.Id} state after edit:  {db.Entry(first).State}");
    Console.WriteLine($"Context has changes to save: {db.ChangeTracker.HasChanges()}");
}



// Step 3a: identity resolution WITH tracking

Console.WriteLine();
Console.WriteLine("=== Step 3a: same row twice, tracking ===");

using (var db = factory.CreateDbContext(args))
{
    var a = db.Quotes.First(q => q.Id == 1);   // query 1: goes to the database
    var b = db.Quotes.First(q => q.Id == 1);   // query 2: goes to the database again

    Console.WriteLine($"Same C# object? {ReferenceEquals(a, b)}");
    Console.WriteLine($"Entities being tracked: {db.ChangeTracker.Entries().Count()}");
}


// Step 3b: NO identity resolution with AsNoTracking

Console.WriteLine();
Console.WriteLine("=== Step 3b: same row twice, AsNoTracking ===");

using (var db = factory.CreateDbContext(args))
{
    var a = db.Quotes.AsNoTracking().First(q => q.Id == 1);
    var b = db.Quotes.AsNoTracking().First(q => q.Id == 1);

    Console.WriteLine($"Same C# object? {ReferenceEquals(a, b)}");
    Console.WriteLine($"Entities being tracked: {db.ChangeTracker.Entries().Count()}");
}


// Step 3c: a tracked object is NOT refreshed by a new query

Console.WriteLine();
Console.WriteLine("=== Step 3c: stale data with tracking ===");

using (var db = factory.CreateDbContext(args))
{
    var quote = db.Quotes.First(q => q.Id == 1);
    Console.WriteLine($"Likes loaded from database:      {quote.Likes}");

    quote.Likes = 99999;   // change in memory only, never saved

    var again = db.Quotes.First(q => q.Id == 1);   // runs the SQL again
    Console.WriteLine($"Same C# object? {ReferenceEquals(quote, again)}");
    Console.WriteLine($"Likes after re-query (tracking): {again.Likes}");

    var fresh = db.Quotes.AsNoTracking().First(q => q.Id == 1);
    Console.WriteLine($"Likes really in the database:    {fresh.Likes}");
}


// Step 4: measure a 10,000-row read, tracking and non-tracking.

Console.WriteLine();
Console.WriteLine("=== Step 4: 10,000-row read ===");

Measure("Tracking", db => db.Quotes.ToList().Count);

Measure("AsNoTracking", db =>
    db.Quotes.AsNoTracking().ToList().Count);

void Measure(string name, Func<TrackingLabDbContext, int> runQuery)
{
    const int runs = 5;

    // Warm-up: not measured
    using (var warmUp = factory.CreateDbContext(args))
    {
        runQuery(warmUp);
    }

    double totalMs = 0;
    long totalBytes = 0;
    int rows = 0;

    for (int i = 0; i < runs; i++)
    {
        using var db = factory.CreateDbContext(args);

        // Run garbage collection before measurement.
        GC.Collect();
        GC.WaitForPendingFinalizers();
        GC.Collect();

        long bytesBefore = GC.GetAllocatedBytesForCurrentThread();

        var stopwatch = Stopwatch.StartNew();

        rows = runQuery(db);

        stopwatch.Stop();

        long bytesAfter = GC.GetAllocatedBytesForCurrentThread();

        totalMs += stopwatch.Elapsed.TotalMilliseconds;
        totalBytes += bytesAfter - bytesBefore;
    }

    double avgMs = totalMs / runs;
    double avgMb = totalBytes / runs / 1024.0 / 1024.0;

    Console.WriteLine(
        $"{name,-13} rows: {rows}   " +
        $"avg time: {avgMs,7:F1} ms   " +
        $"avg allocated: {avgMb,6:F2} MB");
}

