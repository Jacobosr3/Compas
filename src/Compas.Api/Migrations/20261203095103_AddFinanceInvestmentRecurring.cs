using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Compas.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddFinanceInvestmentRecurring : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "HoldingId",
                table: "FinanceTransactions",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "HoldingUnits",
                table: "FinanceTransactions",
                type: "TEXT",
                precision: 28,
                scale: 10,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "HoldingId",
                table: "FinanceRecurrings",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_FinanceTransactions_HoldingId",
                table: "FinanceTransactions",
                column: "HoldingId");

            migrationBuilder.CreateIndex(
                name: "IX_FinanceRecurrings_HoldingId",
                table: "FinanceRecurrings",
                column: "HoldingId");

            migrationBuilder.AddForeignKey(
                name: "FK_FinanceRecurrings_FinanceHoldings_HoldingId",
                table: "FinanceRecurrings",
                column: "HoldingId",
                principalTable: "FinanceHoldings",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_FinanceTransactions_FinanceHoldings_HoldingId",
                table: "FinanceTransactions",
                column: "HoldingId",
                principalTable: "FinanceHoldings",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_FinanceRecurrings_FinanceHoldings_HoldingId",
                table: "FinanceRecurrings");

            migrationBuilder.DropForeignKey(
                name: "FK_FinanceTransactions_FinanceHoldings_HoldingId",
                table: "FinanceTransactions");

            migrationBuilder.DropIndex(
                name: "IX_FinanceTransactions_HoldingId",
                table: "FinanceTransactions");

            migrationBuilder.DropIndex(
                name: "IX_FinanceRecurrings_HoldingId",
                table: "FinanceRecurrings");

            migrationBuilder.DropColumn(
                name: "HoldingId",
                table: "FinanceTransactions");

            migrationBuilder.DropColumn(
                name: "HoldingUnits",
                table: "FinanceTransactions");

            migrationBuilder.DropColumn(
                name: "HoldingId",
                table: "FinanceRecurrings");
        }
    }
}
