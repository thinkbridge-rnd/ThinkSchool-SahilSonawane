namespace CodeFirstLab.Models;

// One row of the Quotes table.
// Compare with day-7/piece1/sql/01-schema.sql:
//
//   CREATE TABLE dbo.Quotes
//   (
//       Id        INT IDENTITY(1, 1) NOT NULL PRIMARY KEY,
//       AuthorId  INT NOT NULL REFERENCES dbo.Authors (Id),   <- AuthorId + Author (convention)
//       Text      NVARCHAR(1000) NOT NULL,                    <- HasMaxLength(1000)
//       CreatedAt DATETIME2(0) NOT NULL DEFAULT SYSUTCDATETIME()
//   );
public class Quote
{
    public int Id { get; set; }

    // "<NavigationName>Id" next to a navigation property = the foreign key column.
    public int AuthorId { get; set; }

    // Navigation back to the author. "null!" tells the compiler EF fills it in.
    public Author Author { get; set; } = null!;

    public string Text { get; set; } = string.Empty;

    // DateTime -> DATETIME2. LabDbContext sets datetime2(0) and the default.
    public DateTime CreatedAt { get; set; }
}
