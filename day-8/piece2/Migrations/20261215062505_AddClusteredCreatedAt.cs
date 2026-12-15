using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IndexLab.Migrations
{
    /// <inheritdoc />
    public partial class AddClusteredCreatedAt : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "CIX_Quotes_CreatedAt_Id",
                table: "Quotes",
                columns: new[] { "CreatedAt", "Id" },
                unique: true)
                .Annotation("SqlServer:Clustered", true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "CIX_Quotes_CreatedAt_Id",
                table: "Quotes");
        }
    }
}
