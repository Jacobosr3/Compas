namespace Compas.Api.Dtos;

// Finanzas: todos los importes en céntimos (long) y las fechas como "yyyy-MM-dd".

public record FinanceAccountDto(
    int Id, string Name, string Type, string Currency, long InitialBalanceCents, long BalanceCents,
    string Color, bool IsArchived, int SortOrder);

public record FinanceAccountInput(string Name, string Type, long InitialBalanceCents, string? Color, bool? IsArchived, int? SortOrder);

public record FinanceCategoryDto(int Id, string Name, string Kind, string Color, string? Emoji, bool IsArchived);

public record FinanceCategoryInput(string Name, string Kind, string? Color, string? Emoji, bool? IsArchived);

public record FinanceTransactionDto(
    int Id, int AccountId, string AccountName, string Date, long AmountCents, string Kind,
    int? CategoryId, string? CategoryName, string? CategoryColor, string? CategoryEmoji,
    int? TransferAccountId, string? TransferAccountName, string? Note, int? RecurringId,
    int? HoldingId = null, string? HoldingName = null, bool IsInvestment = false);

/// <summary>Kind: expense, income o transfer (con TransferAccountId). AmountCents siempre positivo.
/// Shares: solo gastos; null deja el reparto como está, lista vacía lo quita.
/// Kind "investment" (solo al crear) con HoldingId: aportación de la cuenta a esa inversión.</summary>
public record FinanceTransactionInput(
    int AccountId, string Date, long AmountCents, string Kind, int? CategoryId, int? TransferAccountId, string? Note,
    List<FinanceShareInput>? Shares = null, int? HoldingId = null);

/// <summary>Fila de un CSV ya interpretada en el cliente: importe con signo (negativo = gasto).</summary>
/// <summary>
/// Movimiento enviado por el atajo del móvil. Importe en texto ("12,50", "12.5 €") para aceptar lo que dé Atajos.
/// Kind: gasto (por defecto), ingreso, transferencia o inversión. Target: lo elegido en la lista de opciones
/// (categoría, o «Origen → Destino»); Account / To son la alternativa por campos sueltos.
/// </summary>
public record FinanceQuickExpense(
    string? Amount, string? Category, string? Account, string? Note, string? Merchant, string? Date,
    string? Kind = null, string? Target = null, string? To = null, string? Card = null);

/// <summary>Resultado del atajo: el movimiento creado y un mensaje listo para mostrar en una notificación.</summary>
public record FinanceQuickExpenseResult(int Id, long AmountCents, string? Category, string Account, string Date, string Message);

public record FinanceImportRow(string Date, long AmountCents, string? Note, int? CategoryId);

public record FinanceImportInput(int AccountId, List<FinanceImportRow> Rows);

public record FinanceImportResult(int Imported, int Skipped);

public record FinanceBudgetDto(
    int Id, int CategoryId, string CategoryName, string CategoryColor, string? CategoryEmoji,
    long MonthlyLimitCents, long SpentCents,
    // Lo que sobró (+) o faltó (−) en los tramos anteriores; disponible = límite + arrastre.
    long CarryCents = 0, string PeriodStart = "", string PeriodEnd = "", bool PeriodFromPayday = false);

public record FinanceBudgetInput(int CategoryId, long MonthlyLimitCents);

public record FinanceRecurringDto(
    int Id, string Name, long AmountCents, string Kind, int AccountId, string AccountName,
    int? CategoryId, string? CategoryName, string? CategoryColor, string? CategoryEmoji,
    string Frequency, int AnchorDay, string NextDate, bool IsActive, long MonthlyEquivalentCents,
    List<FinanceShareInput> Shares, long MyShareCents, int? HoldingId, string? HoldingName);

/// <summary>Persona con la que se comparte un gasto y lo que le toca pagar.</summary>
public record FinanceShareInput(string Name, long AmountCents);

/// <summary>Lo que te debe una persona de un gasto compartido ya registrado.</summary>
public record FinanceShareItemDto(
    int Id, int TransactionId, string Name, long AmountCents,
    string Date, string Concept, int? RecurringId, int AccountId, string AccountName,
    bool Paid, int? PaidTransactionId, string? PaidDate);

public record FinanceRecurringInput(
    string Name, long AmountCents, string Kind, int AccountId, int? CategoryId, string Frequency, string NextDate, bool? IsActive,
    List<FinanceShareInput>? Shares = null, int? HoldingId = null);

public record FinanceDebtDto(
    int Id, string Name, long OutstandingCents, double InterestRatePct, long MonthlyPaymentCents, string? Notes,
    int? MonthsLeft, string UpdatedAt);

public record FinanceDebtInput(string Name, long OutstandingCents, double InterestRatePct, long MonthlyPaymentCents, string? Notes);

public record FinanceHoldingDto(
    int Id, string Name, string Kind, string? Symbol, decimal Quantity, long CostBasisCents, decimal UnitPrice,
    long ValueCents, long GainCents, string PriceUpdatedAt);

public record FinanceHoldingInput(string Name, string Kind, string? Symbol, decimal Quantity, long CostBasisCents, decimal UnitPrice);

public record FinanceUpcomingDto(int RecurringId, string Name, string Date, long AmountCents, string Kind, string? CategoryEmoji);

public record FinanceHistoryPointDto(string Month, long NetWorthCents);

public record FinanceCategorySpendDto(int? CategoryId, string Name, string Color, string? Emoji, long AmountCents);

/// <summary>Todo lo que necesita la pantalla de resumen.</summary>
public record FinanceOverviewDto(
    bool HasData,
    long NetWorthCents, long AssetsCents, long LiabilitiesCents,
    long LiquidCents, long AccountsCents, long InvestmentsCents, long DebtsCents,
    string Month, long MonthIncomeCents, long MonthExpenseCents,
    long AvgMonthlyIncomeCents, long AvgMonthlyExpenseCents, int MonthsOfData,
    List<FinanceAccountDto> Accounts,
    List<FinanceBudgetDto> Budgets,
    List<FinanceUpcomingDto> Upcoming,
    List<FinanceHistoryPointDto> History,
    List<FinanceCategorySpendDto> MonthByCategory,
    int RecurringPosted,
    long PendingSharesCents,
    int PendingSharesCount,
    // Periodo del resumen: desde la última nómina (PeriodFromPayday) o desde el día 1 del mes.
    string PeriodStart = "",
    bool PeriodFromPayday = false,
    long NetWorthAtPeriodStartCents = 0);

/// <summary>Mode: cash (pago de una vez) o financed (a plazos, con Months e InterestRatePct).</summary>
/// <summary>AccountId: cuenta de la que saldría el dinero (opcional; sin ella se usa todo el dinero disponible).</summary>
public record FinanceAffordInput(long PriceCents, string Mode, int? Months, double? InterestRatePct, int? BufferMonths, int? AccountId = null);

/// <summary>Verdict: yes, tight o no.</summary>
public record FinanceAffordResultDto(
    string Verdict, string Headline, List<string> Reasons,
    long LiquidCents, long LiquidAfterCents, long BufferCents,
    long AvgMonthlyIncomeCents, long AvgMonthlyExpenseCents, long MonthlyFreeCents,
    long? MonthlyPaymentCents, long? TotalInterestCents, int? MonthsToSave, double? DebtRatioPct, int MonthsOfData,
    string? AccountName = null, long? AccountAfterCents = null);
