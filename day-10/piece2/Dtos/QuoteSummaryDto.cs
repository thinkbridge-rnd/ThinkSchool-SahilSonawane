namespace TrackingLab.Dtos;

// Only what a "top quotes" list needs. No Text, Category or CreatedAt.
public class QuoteSummaryDto
{
    public int Id { get; set; }
    public string Author { get; set; } = "";
    public int Likes { get; set; }
}