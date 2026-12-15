using IndexLab.Models;
using Microsoft.EntityFrameworkCore;

namespace IndexLab.Data;

public class IndexLabDbContext(DbContextOptions<IndexLabDbContext> options) : DbContext(options)
{
    // Which indexes exist. Raise it by one, then run
    // "dotnet ef migrations add <Name>" and "dotnet ef database update".
    //   0 = heap: no clustered index (baseline)              -> CreateQuotesHeap
    //   1 = + clustered index on (CreatedAt, Id)             -> AddClusteredCreatedAt
    //   2 = + non-clustered index on AuthorId                -> AddAuthorIndex
    //   3 = + non-clustered covering index on Category,
    //         CreatedAt INCLUDE (Likes)                      -> AddCategoryCoveringIndex
    // static readonly (not const) so the compiler doesn't warn about "unreachable code".
    // public static readonly int Stage = 0;
    // public static readonly int Stage = 1;

    // public static readonly int Stage = 2;
    public static readonly int Stage = 3;

    public DbSet<Quote> Quotes => Set<Quote>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Quote>(q =>
        {
            q.ToTable("Quotes");

            // Primary key stays NONCLUSTERED, so the table starts as a heap.
            // That frees the clustered slot for the CreatedAt index in stage 1.
            q.HasKey(x => x.Id).IsClustered(false);

            q.Property(x => x.Category).HasMaxLength(20);
            q.Property(x => x.Text).HasMaxLength(200);
            q.Property(x => x.CreatedAt).HasColumnType("datetime2(0)");

            if (Stage >= 1)
            {
                // Clustered index: the table rows themselves are stored in CreatedAt order.
                // Id is added so the key is unique.
                q.HasIndex(x => new { x.CreatedAt, x.Id })
                    .IsUnique()
                    .IsClustered()
                    .HasDatabaseName("CIX_Quotes_CreatedAt_Id");
            }

            if (Stage >= 2)
            {
                // Non-clustered index 1: find one author's quotes quickly.
                q.HasIndex(x => x.AuthorId)
                    .HasDatabaseName("IX_Quotes_AuthorId");
            }

            if (Stage >= 3)
            {
                // Non-clustered index 2: covering index. Category + CreatedAt are the key,
                // Likes is stored in the leaf, so the query never touches the table.
                q.HasIndex(x => new { x.Category, x.CreatedAt })
                    .IncludeProperties(x => x.Likes)
                    .HasDatabaseName("IX_Quotes_Category_CreatedAt");
            }
        });
    }
}
