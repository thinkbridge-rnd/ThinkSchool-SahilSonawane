using Microsoft.EntityFrameworkCore;
using TrackingLab.Models;

namespace TrackingLab.Data;

public class TrackingLabDbContext(DbContextOptions<TrackingLabDbContext> options) : DbContext(options)
{
    public DbSet<Quote> Quotes => Set<Quote>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Quote>(q =>
        {
            q.Property(x => x.Author).HasMaxLength(100);
            q.Property(x => x.Category).HasMaxLength(20);
            q.Property(x => x.Text).HasMaxLength(300);
        });
    }
}