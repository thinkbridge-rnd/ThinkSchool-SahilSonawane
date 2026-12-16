using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace IsolationLab.Data;

// Used by "dotnet ef" and by Program.cs.
// Same SQL Server as Day 8 (the day8-piece2 container on port 1433),
// but its own database: IsolationLab. Day 8's IndexLab is not touched.
// Set ISOLATIONLAB_CONNECTION to point somewhere else.
public class IsolationLabDbContextFactory : IDesignTimeDbContextFactory<IsolationLabDbContext>
{
    // Local Docker password only. Never reuse it anywhere real.
    private const string DefaultConnection =
        "Server=localhost,1433;Database=IsolationLab;User Id=sa;Password=Local_Dev_Only_Pa55;TrustServerCertificate=True";

    public IsolationLabDbContext CreateDbContext(string[] args)
    {
        var connection = Environment.GetEnvironmentVariable("ISOLATIONLAB_CONNECTION") ?? DefaultConnection;

        var options = new DbContextOptionsBuilder<IsolationLabDbContext>()
            .UseSqlServer(connection)
            .Options;

        return new IsolationLabDbContext(options);
    }
}
