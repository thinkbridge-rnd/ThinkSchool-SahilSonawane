
using Microsoft.EntityFrameworkCore;
using QuotesApi.BackgroundJobs;
using QuotesApi.Models;

namespace QuotesApi.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public DbSet<Quote> Quotes => Set<Quote>();

    public DbSet<User> Users => Set<User>();

    public DbSet<Collection> Collections => Set<Collection>();

    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();

    // Day 19: message IDs that each consumer has already handled.
    public DbSet<ProcessedMessage> ProcessedMessages => Set<ProcessedMessage>();

    // Day-20 : Outbox messages:-
        // Day 20: events waiting to be published, and those already published.
    public DbSet<OutboxMessage> OutboxMessages => Set<OutboxMessage>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<ProcessedMessage>(entity =>
        {
            // The database itself rejects a second row for the same consumer
            // and message. This is what makes the handlers idempotent.
            entity.HasKey(m => new { m.ConsumerName, m.MessageId });

            entity.Property(m => m.ConsumerName).HasMaxLength(50);

            // 128 is the longest MessageId Service Bus allows.
            entity.Property(m => m.MessageId).HasMaxLength(128);
        });

                modelBuilder.Entity<OutboxMessage>(entity =>
        {
            // One quote can have many events. If the quote is deleted, keep
            // the event: it may not have been published yet.
            entity.HasOne(m => m.Quote)
                .WithMany()
                .HasForeignKey(m => m.QuoteId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<Collection>(collection =>
        {
            collection.HasKey(c => c.Id);

            collection.Property(c => c.Name)
                .IsRequired()
                .HasMaxLength(80);

           collection.OwnsMany(c => c.Items, item =>
{
    item.ToTable("CollectionItems");

    item.WithOwner()
        .HasForeignKey("CollectionId");

    item.Property<int>("CollectionId")
        .ValueGeneratedNever();

    item.Property(i => i.QuoteId)
        .IsRequired()
        .ValueGeneratedNever();

    item.Property(i => i.AddedAt)
        .IsRequired();

    item.HasKey("CollectionId", "QuoteId");
});

            collection.Navigation(c => c.Items)
                .UsePropertyAccessMode(PropertyAccessMode.Field);
        });

        modelBuilder.Entity<RefreshToken>(entity =>
        {
            entity.HasKey(rt => rt.Id);

            entity.Property(rt => rt.Token)
                .IsRequired()
                .HasMaxLength(64);

            entity.HasIndex(rt => rt.Token)
                .IsUnique();

            entity.Property(rt => rt.ReplacedByToken)
                .HasMaxLength(64);

            // Optimistic concurrency: EF adds "AND RevokedAt IS NULL" to the
            // UPDATE, so if two requests rotate the same token at once,
            // the loser updates 0 rows and gets DbUpdateConcurrencyException.
            entity.Property(rt => rt.RevokedAt)
                .IsConcurrencyToken();

            entity.HasIndex(rt => rt.FamilyId);

            entity.HasOne(rt => rt.User)
                .WithMany()
                .HasForeignKey(rt => rt.UserId)
                .IsRequired();
        });
    }
}
