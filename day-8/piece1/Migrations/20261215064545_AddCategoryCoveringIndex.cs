using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IndexLab.Migrations
{
    /// <inheritdoc />
    public partial class AddCategoryCoveringIndex : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "IX_Quotes_Category_CreatedAt",
                table: "Quotes",
                columns: new[] { "Category", "CreatedAt" })
                .Annotation("SqlServer:Include", new[] { "Likes" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Quotes_Category_CreatedAt",
                table: "Quotes");
        }
    }
}
