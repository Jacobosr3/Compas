using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Compas.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddFinanceShares : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "FinanceRecurringShares",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    UserId = table.Column<int>(type: "INTEGER", nullable: false),
                    RecurringId = table.Column<int>(type: "INTEGER", nullable: false),
                    Name = table.Column<string>(type: "TEXT", maxLength: 60, nullable: false),
                    AmountCents = table.Column<long>(type: "INTEGER", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_FinanceRecurringShares", x => x.Id);
                    table.ForeignKey(
                        name: "FK_FinanceRecurringShares_FinanceRecurrings_RecurringId",
                        column: x => x.RecurringId,
                        principalTable: "FinanceRecurrings",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "FinanceTransactionShares",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    UserId = table.Column<int>(type: "INTEGER", nullable: false),
                    TransactionId = table.Column<int>(type: "INTEGER", nullable: false),
                    Name = table.Column<string>(type: "TEXT", maxLength: 60, nullable: false),
                    AmountCents = table.Column<long>(type: "INTEGER", nullable: false),
                    PaidTransactionId = table.Column<int>(type: "INTEGER", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_FinanceTransactionShares", x => x.Id);
                    table.ForeignKey(
                        name: "FK_FinanceTransactionShares_FinanceTransactions_PaidTransactionId",
                        column: x => x.PaidTransactionId,
                        principalTable: "FinanceTransactions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_FinanceTransactionShares_FinanceTransactions_TransactionId",
                        column: x => x.TransactionId,
                        principalTable: "FinanceTransactions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_FinanceRecurringShares_RecurringId",
                table: "FinanceRecurringShares",
                column: "RecurringId");

            migrationBuilder.CreateIndex(
                name: "IX_FinanceTransactionShares_PaidTransactionId",
                table: "FinanceTransactionShares",
                column: "PaidTransactionId");

            migrationBuilder.CreateIndex(
                name: "IX_FinanceTransactionShares_TransactionId",
                table: "FinanceTransactionShares",
                column: "TransactionId");

            migrationBuilder.CreateIndex(
                name: "IX_FinanceTransactionShares_UserId_PaidTransactionId",
                table: "FinanceTransactionShares",
                columns: new[] { "UserId", "PaidTransactionId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "FinanceRecurringShares");

            migrationBuilder.DropTable(
                name: "FinanceTransactionShares");
        }
    }
}
