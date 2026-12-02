using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Compas.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddManualMacroTargets : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<double>(
                name: "CarbsTargetG",
                table: "UserProfiles",
                type: "REAL",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "FatTargetG",
                table: "UserProfiles",
                type: "REAL",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "ProteinTargetG",
                table: "UserProfiles",
                type: "REAL",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CarbsTargetG",
                table: "UserProfiles");

            migrationBuilder.DropColumn(
                name: "FatTargetG",
                table: "UserProfiles");

            migrationBuilder.DropColumn(
                name: "ProteinTargetG",
                table: "UserProfiles");
        }
    }
}
