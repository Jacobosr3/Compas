namespace Compas.Api.Models;

// Finanzas personales: cuentas, movimientos, categorías, presupuestos, recurrentes, deudas e inversiones.
// El dinero se guarda siempre en céntimos enteros (long) para no arrastrar errores de redondeo.

/// <summary>Cuenta de dinero: efectivo, banco, ahorro, inversión u otra. Su saldo = saldo inicial + movimientos.</summary>
public class FinanceAccount : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Name { get; set; } = "";
    /// <summary>cash, bank, savings, investment u other.</summary>
    public string Type { get; set; } = "bank";
    public string Currency { get; set; } = "EUR";
    public long InitialBalanceCents { get; set; }
    public string Color { get; set; } = "#22d3ee";
    public bool IsArchived { get; set; }
    public int SortOrder { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Categoría de gasto o de ingreso.</summary>
public class FinanceCategory : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Name { get; set; } = "";
    /// <summary>expense o income.</summary>
    public string Kind { get; set; } = "expense";
    public string Color { get; set; } = "#94a3b8";
    public string? Emoji { get; set; }
    public bool IsArchived { get; set; }
}

/// <summary>
/// Movimiento. El importe es siempre positivo y el sentido lo da <see cref="Kind"/>: un gasto resta de la cuenta,
/// un ingreso suma y una transferencia resta de <see cref="AccountId"/> y suma a <see cref="TransferAccountId"/>.
/// </summary>
public class FinanceTransaction : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public int AccountId { get; set; }
    public FinanceAccount? Account { get; set; }
    /// <summary>Día del movimiento (sin hora).</summary>
    public DateTime Date { get; set; }
    public long AmountCents { get; set; }
    /// <summary>expense, income o transfer.</summary>
    public string Kind { get; set; } = "expense";
    public int? CategoryId { get; set; }
    public FinanceCategory? Category { get; set; }
    public int? TransferAccountId { get; set; }
    public FinanceAccount? TransferAccount { get; set; }
    public string? Note { get; set; }
    /// <summary>Recurrente que lo generó (si lo hay): con la fecha forma una clave única para no duplicar.</summary>
    public int? RecurringId { get; set; }
    /// <summary>Huella de la fila importada desde CSV, para no importar dos veces lo mismo.</summary>
    public string? ImportHash { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    /// <summary>Partes que te deben otras personas de este gasto (solo en gastos compartidos).</summary>
    public List<FinanceTransactionShare> Shares { get; set; } = [];
    /// <summary>
    /// Aportación a una inversión: es una transferencia sin cuenta de destino que suma <see cref="HoldingUnits"/>
    /// participaciones a la posición (y el importe a lo invertido). Al borrarla se deshace.
    /// </summary>
    public int? HoldingId { get; set; }
    public FinanceHolding? Holding { get; set; }
    public decimal? HoldingUnits { get; set; }
}

/// <summary>Límite de gasto mensual de una categoría.</summary>
public class FinanceBudget : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public int CategoryId { get; set; }
    public FinanceCategory? Category { get; set; }
    public long MonthlyLimitCents { get; set; }
    /// <summary>Día en que se creó: lo que sobra o falta se arrastra de tramo en tramo desde el tramo que contiene esta fecha.</summary>
    public DateTime CreatedAt { get; set; } = DateTime.Today;
}

/// <summary>Gasto o ingreso que se repite (alquiler, nómina, suscripciones). Se registra solo al llegar su fecha.</summary>
public class FinanceRecurring : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Name { get; set; } = "";
    public long AmountCents { get; set; }
    /// <summary>expense, income o investment (aportación periódica de la cuenta a <see cref="HoldingId"/>).</summary>
    public string Kind { get; set; } = "expense";
    public int AccountId { get; set; }
    public FinanceAccount? Account { get; set; }
    public int? CategoryId { get; set; }
    public FinanceCategory? Category { get; set; }
    public int? HoldingId { get; set; }
    public FinanceHolding? Holding { get; set; }
    /// <summary>weekly, monthly o yearly.</summary>
    public string Frequency { get; set; } = "monthly";
    /// <summary>Día del mes elegido (1-31). Si el mes es más corto, se usa su último día.</summary>
    public int AnchorDay { get; set; } = 1;
    /// <summary>Próxima fecha en la que se registrará.</summary>
    public DateTime NextDate { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    /// <summary>Si es un gasto compartido: con quién y cuánto le toca a cada uno.</summary>
    public List<FinanceRecurringShare> Shares { get; set; } = [];
}

/// <summary>Deuda (préstamo, hipoteca, tarjeta): resta del patrimonio lo que queda por pagar.</summary>
public class FinanceDebt : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Name { get; set; } = "";
    public long OutstandingCents { get; set; }
    /// <summary>Interés anual en %, p. ej. 3.5.</summary>
    public double InterestRatePct { get; set; }
    public long MonthlyPaymentCents { get; set; }
    public string? Notes { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Posición de inversión o cripto. Valor = cantidad × precio unitario (que se actualiza a mano).</summary>
public class FinanceHolding : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Name { get; set; } = "";
    /// <summary>stock, fund, etf, crypto u other.</summary>
    public string Kind { get; set; } = "fund";
    public string? Symbol { get; set; }
    public decimal Quantity { get; set; }
    /// <summary>Total invertido (para calcular la rentabilidad).</summary>
    public long CostBasisCents { get; set; }
    /// <summary>Precio actual de una unidad, en euros.</summary>
    public decimal UnitPrice { get; set; }
    public DateTime PriceUpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Persona con la que se comparte un gasto recurrente y lo que le toca pagar cada vez.</summary>
public class FinanceRecurringShare : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public int RecurringId { get; set; }
    public FinanceRecurring? Recurring { get; set; }
    public string Name { get; set; } = "";
    public long AmountCents { get; set; }
}

/// <summary>
/// Lo que una persona te debe de un gasto compartido ya registrado. Al marcarlo como cobrado se crea un ingreso
/// (<see cref="PaidTransactionId"/>) en la misma cuenta; si se borra ese ingreso, vuelve a quedar pendiente.
/// </summary>
public class FinanceTransactionShare : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public int TransactionId { get; set; }
    public FinanceTransaction? Transaction { get; set; }
    public string Name { get; set; } = "";
    public long AmountCents { get; set; }
    public int? PaidTransactionId { get; set; }
    public FinanceTransaction? PaidTransaction { get; set; }
}
