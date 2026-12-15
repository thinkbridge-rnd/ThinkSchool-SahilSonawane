using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IndexLab.Migrations
{
    /// <inheritdoc />
    public partial class AddAuthorIndex : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "IX_Quotes_AuthorId",
                table: "Quotes",
                column: "AuthorId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Quotes_AuthorId",
                table: "Quotes");
        }
    }
}
