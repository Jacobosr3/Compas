using Compas.Api.Dtos;
using Compas.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace Compas.Api.Controllers;

/// <summary>Finanzas personales del usuario de la sesión.</summary>
[ApiController]
[Route("api/finance")]
public class FinanceController : ControllerBase
{
    private readonly FinanceService _fin;

    public FinanceController(FinanceService fin) => _fin = fin;

    private async Task<ActionResult<T>> Run<T>(Func<Task<T?>> action) where T : class
    {
        try { return await action() is { } r ? r : NotFound(); }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
        catch (KeyNotFoundException) { return NotFound(); }
    }

    private async Task<IActionResult> Delete(Func<Task<bool>> action)
    {
        try { return await action() ? NoContent() : NotFound(); }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
    }

    [HttpGet("overview")]
    public Task<FinanceOverviewDto> Overview(CancellationToken ct) => _fin.OverviewAsync(ct);

    [HttpPost("afford")]
    public Task<ActionResult<FinanceAffordResultDto>> Afford(FinanceAffordInput input, CancellationToken ct) =>
        Run<FinanceAffordResultDto>(async () => await _fin.AffordAsync(input, ct));

    // cuentas
    [HttpGet("accounts")]
    public Task<List<FinanceAccountDto>> Accounts(CancellationToken ct) => _fin.ListAccountsAsync(ct);
    [HttpPost("accounts")]
    public Task<ActionResult<FinanceAccountDto>> CreateAccount(FinanceAccountInput input, CancellationToken ct) =>
        Run<FinanceAccountDto>(async () => await _fin.SaveAccountAsync(null, input, ct));
    [HttpPut("accounts/{id:int}")]
    public Task<ActionResult<FinanceAccountDto>> UpdateAccount(int id, FinanceAccountInput input, CancellationToken ct) =>
        Run<FinanceAccountDto>(async () => await _fin.SaveAccountAsync(id, input, ct));
    [HttpDelete("accounts/{id:int}")]
    public Task<IActionResult> DeleteAccount(int id, CancellationToken ct) => Delete(() => _fin.DeleteAccountAsync(id, ct));

    // categorías
    [HttpGet("categories")]
    public Task<List<FinanceCategoryDto>> Categories(CancellationToken ct) => _fin.ListCategoriesAsync(ct);
    [HttpPost("categories")]
    public Task<ActionResult<FinanceCategoryDto>> CreateCategory(FinanceCategoryInput input, CancellationToken ct) =>
        Run<FinanceCategoryDto>(async () => await _fin.SaveCategoryAsync(null, input, ct));
    [HttpPut("categories/{id:int}")]
    public Task<ActionResult<FinanceCategoryDto>> UpdateCategory(int id, FinanceCategoryInput input, CancellationToken ct) =>
        Run<FinanceCategoryDto>(async () => await _fin.SaveCategoryAsync(id, input, ct));
    [HttpDelete("categories/{id:int}")]
    public Task<IActionResult> DeleteCategory(int id, CancellationToken ct) => Delete(() => _fin.DeleteCategoryAsync(id, ct));

    // movimientos
    [HttpGet("transactions")]
    public Task<ActionResult<List<FinanceTransactionDto>>> Transactions(
        [FromQuery] string? from, [FromQuery] string? to, [FromQuery] int? accountId, [FromQuery] int? categoryId,
        [FromQuery] string? kind, [FromQuery] string? q, [FromQuery] int limit = 500, CancellationToken ct = default) =>
        Run<List<FinanceTransactionDto>>(async () => await _fin.ListTransactionsAsync(from, to, accountId, categoryId, kind, q, limit, ct));
    [HttpPost("transactions")]
    public Task<ActionResult<FinanceTransactionDto>> CreateTransaction(FinanceTransactionInput input, CancellationToken ct) =>
        Run<FinanceTransactionDto>(async () => await _fin.CreateTransactionAsync(input, ct));
    [HttpPut("transactions/{id:int}")]
    public Task<ActionResult<FinanceTransactionDto>> UpdateTransaction(int id, FinanceTransactionInput input, CancellationToken ct) =>
        Run(() => _fin.UpdateTransactionAsync(id, input, ct));
    [HttpDelete("transactions/{id:int}")]
    public Task<IActionResult> DeleteTransaction(int id, CancellationToken ct) => Delete(() => _fin.DeleteTransactionAsync(id, ct));
    [HttpPost("transactions/import")]
    [RequestSizeLimit(4 * 1024 * 1024)]
    public Task<ActionResult<FinanceImportResult>> Import(FinanceImportInput input, CancellationToken ct) =>
        Run<FinanceImportResult>(async () => await _fin.ImportAsync(input, ct));

    // presupuestos
    [HttpGet("budgets")]
    public Task<ActionResult<List<FinanceBudgetDto>>> Budgets([FromQuery] string? month, CancellationToken ct) =>
        Run<List<FinanceBudgetDto>>(async () => await _fin.ListBudgetsAsync(month, ct));
    [HttpPut("budgets")]
    public Task<ActionResult<FinanceBudgetDto>> UpsertBudget(FinanceBudgetInput input, CancellationToken ct) =>
        Run<FinanceBudgetDto>(async () => await _fin.UpsertBudgetAsync(input, ct));
    [HttpDelete("budgets/{id:int}")]
    public Task<IActionResult> DeleteBudget(int id, CancellationToken ct) => Delete(() => _fin.DeleteBudgetAsync(id, ct));

    // recurrentes
    [HttpGet("recurrings")]
    public Task<List<FinanceRecurringDto>> Recurrings(CancellationToken ct) => _fin.ListRecurringsAsync(ct);
    [HttpPost("recurrings")]
    public Task<ActionResult<FinanceRecurringDto>> CreateRecurring(FinanceRecurringInput input, CancellationToken ct) =>
        Run<FinanceRecurringDto>(async () => await _fin.SaveRecurringAsync(null, input, ct));
    [HttpPut("recurrings/{id:int}")]
    public Task<ActionResult<FinanceRecurringDto>> UpdateRecurring(int id, FinanceRecurringInput input, CancellationToken ct) =>
        Run<FinanceRecurringDto>(async () => await _fin.SaveRecurringAsync(id, input, ct));
    [HttpDelete("recurrings/{id:int}")]
    public Task<IActionResult> DeleteRecurring(int id, CancellationToken ct) => Delete(() => _fin.DeleteRecurringAsync(id, ct));

    // gastos compartidos: lo que te deben y marcarlo como cobrado (crea un ingreso)
    [HttpGet("shares")]
    public Task<List<FinanceShareItemDto>> Shares([FromQuery] bool all = false, [FromQuery] int? transactionId = null, CancellationToken ct = default) =>
        _fin.ListSharesAsync(all, transactionId, ct);
    [HttpPost("shares/{id:int}/paid")]
    public Task<ActionResult<FinanceShareItemDto>> SharePaid(int id, CancellationToken ct) => Run(() => _fin.MarkSharePaidAsync(id, ct));
    [HttpDelete("shares/{id:int}/paid")]
    public Task<ActionResult<FinanceShareItemDto>> ShareUnpaid(int id, CancellationToken ct) => Run(() => _fin.MarkShareUnpaidAsync(id, ct));

    // deudas
    [HttpGet("debts")]
    public Task<List<FinanceDebtDto>> Debts(CancellationToken ct) => _fin.ListDebtsAsync(ct);
    [HttpPost("debts")]
    public Task<ActionResult<FinanceDebtDto>> CreateDebt(FinanceDebtInput input, CancellationToken ct) =>
        Run<FinanceDebtDto>(async () => await _fin.SaveDebtAsync(null, input, ct));
    [HttpPut("debts/{id:int}")]
    public Task<ActionResult<FinanceDebtDto>> UpdateDebt(int id, FinanceDebtInput input, CancellationToken ct) =>
        Run<FinanceDebtDto>(async () => await _fin.SaveDebtAsync(id, input, ct));
    [HttpDelete("debts/{id:int}")]
    public Task<IActionResult> DeleteDebt(int id, CancellationToken ct) => Delete(() => _fin.DeleteDebtAsync(id, ct));

    // inversiones
    [HttpGet("holdings")]
    public Task<List<FinanceHoldingDto>> Holdings(CancellationToken ct) => _fin.ListHoldingsAsync(ct);
    [HttpPost("holdings")]
    public Task<ActionResult<FinanceHoldingDto>> CreateHolding(FinanceHoldingInput input, CancellationToken ct) =>
        Run<FinanceHoldingDto>(async () => await _fin.SaveHoldingAsync(null, input, ct));
    [HttpPut("holdings/{id:int}")]
    public Task<ActionResult<FinanceHoldingDto>> UpdateHolding(int id, FinanceHoldingInput input, CancellationToken ct) =>
        Run<FinanceHoldingDto>(async () => await _fin.SaveHoldingAsync(id, input, ct));
    [HttpDelete("holdings/{id:int}")]
    public Task<IActionResult> DeleteHolding(int id, CancellationToken ct) => Delete(() => _fin.DeleteHoldingAsync(id, ct));
}
