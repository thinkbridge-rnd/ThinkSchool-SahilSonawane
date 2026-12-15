using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace CodeFirstLab.Data;

// Used by two callers:
//   * the "dotnet ef" tools (IDesignTimeDbContextFactory), to build the
//     DbContext for "migrations add" and "database update"
//   * Program.cs, through CreateOptions()
public sealed class LabDbContextFactory : IDesignTimeDbContextFactory<LabDbContext>
{
    // Local Docker SQL Server only. The sa password is the one in
    // day-7/*/docker-compose.yml; never reuse it anywhere real.
    // Set CODEFIRST_LAB_CONNECTION to point somewhere else.
    private const string DefaultConnection =
        "Server=localhost,1433;Database=QuotesCodeFirstLab;User Id=sa;" +
        "Password=Local_Dev_Only_Pa55;TrustServerCertificate=True";

    public static DbContextOptions<LabDbContext> CreateOptions() =>
        new DbContextOptionsBuilder<LabDbContext>()
            .UseSqlServer(Environment.GetEnvironmentVariable("CODEFIRST_LAB_CONNECTION")
                          ?? DefaultConnection)
            .Options;

    public LabDbContext CreateDbContext(string[] args) => new(CreateOptions());
}
