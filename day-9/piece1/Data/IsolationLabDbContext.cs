using IsolationLab.Models;
using Microsoft.EntityFrameworkCore;

namespace IsolationLab.Data;

public class IsolationLabDbContext(DbContextOptions<IsolationLabDbContext> options) : DbContext(options)
{
    public DbSet<Account> Accounts => Set<Account>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Account>(a =>
        {
            a.ToTable("Accounts");

            // Default primary key: clustered on Id.
            a.HasKey(x => x.Id);

            a.Property(x => x.Owner).HasMaxLength(50);
            a.Property(x => x.Branch).HasMaxLength(20);

            // Money: 18 digits, 2 after the decimal point. Without this EF warns
            // that decimal values may be silently truncated.
            a.Property(x => x.Balance).HasPrecision(18, 2);

            // Seed data: the migration itself inserts these 5 rows.
            // Fictional people. sql/00-reset.sql puts them back between demos.
            a.HasData(
                new Account { Id = 1, Owner = "Asha",  Branch = "Pune",   Balance = 1000.00m },
                new Account { Id = 2, Owner = "Ravi",  Branch = "Pune",   Balance = 2500.00m },
                new Account { Id = 3, Owner = "Meera", Branch = "Mumbai", Balance = 1800.00m },
                new Account { Id = 4, Owner = "Kiran", Branch = "Mumbai", Balance = 3000.00m },
                new Account { Id = 5, Owner = "Dev",   Branch = "Pune",   Balance = 500.00m });
        });
    }
}
