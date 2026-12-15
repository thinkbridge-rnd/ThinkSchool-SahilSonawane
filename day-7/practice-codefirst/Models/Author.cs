namespace CodeFirstLab.Models;

// One row of the Authors table.
// Compare with day-7/piece1/sql/01-schema.sql:
//
//   CREATE TABLE dbo.Authors
//   (
//       Id   INT IDENTITY(1, 1) NOT NULL PRIMARY KEY,   <- "Id" property (convention)
//       Name NVARCHAR(100)      NOT NULL UNIQUE         <- HasMaxLength + HasIndex in LabDbContext
//   );
public class Author
{
    // Named "Id", so EF makes it the primary key and an IDENTITY column.
    public int Id { get; set; }

    // string -> NVARCHAR(MAX) by default. LabDbContext sets the length to 100.
    // Not nullable (no "?"), so the column is NOT NULL.
    public string Name { get; set; } = string.Empty;

    // Navigation property: one author has many quotes.
    // No column is created for this; it tells EF about the relationship.
    public List<Quote> Quotes { get; set; } = [];
}
