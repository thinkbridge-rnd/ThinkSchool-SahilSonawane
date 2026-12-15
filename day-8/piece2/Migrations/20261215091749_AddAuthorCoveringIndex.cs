using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IndexLab.Migrations
{
    /// <inheritdoc />
    public partial class AddAuthorCoveringIndex : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Quotes_AuthorId",
                table: "Quotes");

            migrationBuilder.CreateIndex(
                name: "IX_Quotes_AuthorId_Covering",
                table: "Quotes",
                column: "AuthorId")
                .Annotation("SqlServer:Include", new[] { "Category", "Likes" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Quotes_AuthorId_Covering",
                table: "Quotes");

            migrationBuilder.CreateIndex(
                name: "IX_Quotes_AuthorId",
                table: "Quotes",
                column: "AuthorId");
        }
    }
}
