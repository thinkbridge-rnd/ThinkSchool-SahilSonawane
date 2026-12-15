using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace IndexLab.Data;

// Used by "dotnet ef" (migrations add, database update, migrations script)
// and by Program.cs. Set INDEXLAB_CONNECTION to point somewhere else.
public class IndexLabDbContextFactory : IDesignTimeDbContextFactory<IndexLabDbContext>
{
    // Local Docker password only. Never reuse it anywhere real.
    private const string DefaultConnection =
        "Server=localhost,1433;Database=IndexLab;User Id=sa;Password=Local_Dev_Only_Pa55;TrustServerCertificate=True";

    public IndexLabDbContext CreateDbContext(string[] args)
    {
        var connection = Environment.GetEnvironmentVariable("INDEXLAB_CONNECTION") ?? DefaultConnection;

        var options = new DbContextOptionsBuilder<IndexLabDbContext>()
            .UseSqlServer(connection)
            .Options;

        return new IndexLabDbContext(options);
    }
}
