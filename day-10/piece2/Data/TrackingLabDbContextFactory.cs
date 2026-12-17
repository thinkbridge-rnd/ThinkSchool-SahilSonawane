using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Microsoft.Extensions.Logging;

namespace TrackingLab.Data;

// Creates a TrackingLabDbContext. Used by "dotnet ef" (migrations) and by Program.cs.
public class TrackingLabDbContextFactory : IDesignTimeDbContextFactory<TrackingLabDbContext>
{
    // Same SQL Server container as Day 8 and Day 9, but its own database: TrackingLab.
    // Local Docker password only. Never reuse it anywhere real.
    private const string ConnectionString =
        "Server=localhost,1433;Database=TrackingLab;User Id=sa;Password=Local_Dev_Only_Pa55;TrustServerCertificate=True";

    public TrackingLabDbContext CreateDbContext(string[] args)
    {
        var options = new DbContextOptionsBuilder<TrackingLabDbContext>()
            .UseSqlServer(ConnectionString)
            .LogTo(Console.WriteLine,
                   new[] { DbLoggerCategory.Database.Command.Name },
                   LogLevel.Information)
            .EnableSensitiveDataLogging()
            .Options;

        return new TrackingLabDbContext(options);
    }
}