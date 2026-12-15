namespace IndexLab.Models;

// One row of the 100k-row lab table.
// AuthorId is a plain int on purpose: no Author class and no navigation property.
// If it were a foreign key, EF would create an index on AuthorId by itself,
// and we want to add every index ourselves so we can measure before and after.
public class Quote
{
    public int Id { get; set; }

    public int AuthorId { get; set; }

    public string Category { get; set; } = "";

    public DateTime CreatedAt { get; set; }

    public int Likes { get; set; }

    public string Text { get; set; } = "";
}
