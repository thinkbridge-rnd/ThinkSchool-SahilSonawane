using CodeFirstLab.Models;
using Microsoft.EntityFrameworkCore;

namespace CodeFirstLab.Data;

// The DbContext lists the tables (DbSet) and the rules that conventions
// can't guess (OnModelCreating). "dotnet ef migrations add" reads this class.
public class LabDbContext(DbContextOptions<LabDbContext> options) : DbContext(options)
{
    // Each DbSet becomes a table named after the property: Authors, Quotes.
    public DbSet<Author> Authors => Set<Author>();
    public DbSet<Quote> Quotes => Set<Quote>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Author>(author =>
        {
            // NVARCHAR(100) instead of NVARCHAR(MAX)
            author.Property(a => a.Name).HasMaxLength(100);

            // UNIQUE on Name
            author.HasIndex(a => a.Name).IsUnique();
        });

        modelBuilder.Entity<Quote>(quote =>
        {
            // NVARCHAR(1000)
            quote.Property(q => q.Text).HasMaxLength(1000);

            // DATETIME2(0) DEFAULT SYSUTCDATETIME()
            quote.Property(q => q.CreatedAt)
                 .HasColumnType("datetime2(0)")
                 .HasDefaultValueSql("SYSUTCDATETIME()");

            // FOREIGN KEY (AuthorId) REFERENCES Authors (Id).
            // Conventions would find this on their own; written out to be clear.
            quote.HasOne(q => q.Author)
                 .WithMany(a => a.Quotes)
                 .HasForeignKey(q => q.AuthorId);

            // The same index as Task 1:
            // (AuthorId, CreatedAt DESC, Id DESC) INCLUDE (Text)
            quote.HasIndex(q => new { q.AuthorId, q.CreatedAt, q.Id })
                 .HasDatabaseName("IX_Quotes_AuthorId_CreatedAt")
                 .IsDescending(false, true, true)
                 .IncludeProperties(q => q.Text);
        });
    }
}
