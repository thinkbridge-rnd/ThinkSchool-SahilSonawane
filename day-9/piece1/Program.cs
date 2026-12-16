using IsolationLab.Data;
using Microsoft.EntityFrameworkCore;

// This project exists for its model and migration.
// The demos run as two-session scripts in sql/, from two query tabs in the
// VS Code SQL Server extension. "dotnet run" only shows where things stand.

using var db = new IsolationLabDbContextFactory().CreateDbContext(args);

var applied = db.Database.GetAppliedMigrations().ToList();
var pending = db.Database.GetPendingMigrations().ToList();

Console.WriteLine($"Applied migrations: {(applied.Count == 0 ? "(none)" : string.Join(", ", applied))}");
Console.WriteLine($"Pending migrations: {(pending.Count == 0 ? "(none)" : string.Join(", ", pending))}");

if (pending.Count == 0 && applied.Count > 0)
{
    foreach (var a in db.Accounts.AsNoTracking().OrderBy(a => a.Id))
    {
        Console.WriteLine($"{a.Id}  {a.Owner,-6} {a.Branch,-7} {a.Balance,10:N2}");
    }
}
