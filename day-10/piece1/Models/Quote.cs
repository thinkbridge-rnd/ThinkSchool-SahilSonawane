namespace TrackingLab.Models;

public class Quote  // one table
{
    public int Id { get; set; } // one object = one row

    public string Author { get; set; } = "";

    public string Category { get; set; } = "";

    public string Text { get; set; } = "";

    public DateTime CreatedAt { get; set; }

    public int Likes { get; set; }
}