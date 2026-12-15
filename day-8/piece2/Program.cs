using IndexLab.Data;
using Microsoft.EntityFrameworkCore;

// This project exists for its model and migrations.
// The table is filled and measured with the scripts in sql/, run from the
// VS Code SQL Server extension. "dotnet run" only shows where things stand.

using var db = new IndexLabDbContextFactory().CreateDbContext(args);

Console.WriteLine($"Model stage: {IndexLabDbContext.Stage}");

var applied = db.Database.GetAppliedMigrations().ToList();
var pending = db.Database.GetPendingMigrations().ToList();

Console.WriteLine($"Applied migrations: {(applied.Count == 0 ? "(none)" : string.Join(", ", applied))}");
Console.WriteLine($"Pending migrations: {(pending.Count == 0 ? "(none)" : string.Join(", ", pending))}");

if (pending.Count == 0 && applied.Count > 0)
{
    Console.WriteLine($"Rows in Quotes: {db.Quotes.Count()}");
}
