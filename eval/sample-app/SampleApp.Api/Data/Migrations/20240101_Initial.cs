// EVAL SAMPLE APP — Initial migration
// SEEDED DEFECT #8: SELECT * in raw SQL query (fetches all columns, breaks indexes)
using Microsoft.EntityFrameworkCore.Migrations;

namespace SampleApp.Api.Data.Migrations;

public partial class Initial : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "Users",
            columns: table => new
            {
                Id          = table.Column<int>(nullable: false).Annotation("SqlServer:Identity", "1, 1"),
                TenantId    = table.Column<int>(nullable: false),
                Email       = table.Column<string>(maxLength: 256, nullable: false),
                DisplayName = table.Column<string>(maxLength: 128, nullable: false),
                Role        = table.Column<string>(maxLength: 64, nullable: false, defaultValue: "User"),
                IsDeleted   = table.Column<bool>(nullable: false, defaultValue: false),
                CreatedAt   = table.Column<DateTime>(nullable: false),
            },
            constraints: table => table.PrimaryKey("PK_Users", x => x.Id));

        // DEFECT #8: SELECT * in a seeded data query — over-fetches columns
        migrationBuilder.Sql(
            @"INSERT INTO Users (TenantId, Email, DisplayName, Role, IsDeleted, CreatedAt)
              SELECT * FROM LegacyUsers WHERE MigratedAt IS NULL");
    }

    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.DropTable(name: "Users");
}
