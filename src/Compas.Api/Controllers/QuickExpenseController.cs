using System.Text.Json;
using Compas.Api.Dtos;
using Compas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Compas.Api.Controllers;

/// <summary>
/// Atajo de gastos del iPhone (Atajos de iOS): apunta un gasto sin abrir la app, a mano o con la automatización de
/// Cartera al pagar con Apple Pay. Se autentica con un token del atajo (cmf_...) en "Authorization: Bearer", que solo
/// sirve para esto. Las respuestas son texto plano para mostrarlas tal cual en una notificación del atajo.
/// </summary>
[ApiController]
[AllowAnonymous]
[EnableRateLimiting("quick")]
[Route("api/quick")]
public class QuickExpenseController : ControllerBase
{
    private readonly ApiTokenService _tokens;
    private readonly FinanceService _finance;
    private readonly CurrentUser _currentUser;

    public QuickExpenseController(ApiTokenService tokens, FinanceService finance, CurrentUser currentUser)
    {
        _tokens = tokens;
        _finance = finance;
        _currentUser = currentUser;
    }

    private async Task<bool> AuthorizeAsync(CancellationToken ct)
    {
        var header = Request.Headers.Authorization.ToString();
        var token = header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? header["Bearer ".Length..].Trim() : null;
        var userId = await _tokens.ResolveUserAsync(token, ct, ApiTokenService.ExpensePrefix);
        if (userId is null)
        {
            Response.Headers.WWWAuthenticate = "Bearer";
            return false;
        }
        _currentUser.Set(userId.Value);
        return true;
    }

    private const string Unauthorized401 = "Token del atajo no válido. Créalo en Perfil → Atajo de movimientos.";

    private static ContentResult Text(string text, int status = 200) =>
        new() { Content = text, ContentType = "text/plain; charset=utf-8", StatusCode = status };

    /// <summary>Categorías de gasto, una por línea (para «Elegir de la lista» en el atajo).</summary>
    [HttpGet("expense/categories")]
    public Task<IActionResult> Categories(CancellationToken ct) => Options("gasto", null, ct);

    /// <summary>
    /// Opciones según el tipo (gasto, ingreso, transferencia, inversión), una por línea: categorías; con <c>account</c>,
    /// las cuentas de destino o las inversiones; sin ella, «Origen → Destino».
    /// </summary>
    [HttpGet("expense/options")]
    public async Task<IActionResult> Options([FromQuery] string? kind, [FromQuery] string? account, CancellationToken ct)
    {
        if (!await AuthorizeAsync(ct)) return Text(Unauthorized401, 401);
        try
        {
            var list = await _finance.QuickOptionsAsync(kind, account, ct);
            if (list.Count == 0)
            {
                var k = FinanceService.QuickKind(kind);
                return Text(k == "investment" ? "Añade primero una inversión en Finanzas → Patrimonio." : k == "transfer"
                    ? "Necesitas al menos dos cuentas para transferir." : "No hay categorías.", 400);
            }
            return Text(string.Join("\n", list));
        }
        catch (ArgumentException ex) { return Text(ex.Message, 400); }
    }

    /// <summary>Cuentas activas, una por línea.</summary>
    [HttpGet("expense/accounts")]
    public async Task<IActionResult> Accounts(CancellationToken ct)
    {
        if (!await AuthorizeAsync(ct)) return Text(Unauthorized401, 401);
        return Text(string.Join("\n", await _finance.QuickAccountsAsync(ct)));
    }

    /// <summary>
    /// Apunta un movimiento. Campos (JSON, formulario o query): amount (obligatorio), kind (gasto por defecto), target (lo
    /// elegido en las opciones), category, account, to, note, merchant, date (yyyy-MM-dd) y card (el nombre de la tarjeta de
    /// Cartera: se busca la cuenta cuyo nombre aparece en él y, si no hay ninguna, se usa la de siempre).
    /// Devuelve un mensaje como «Apuntado: 12,50 € en Supermercado · Banco».
    /// </summary>
    [HttpPost("expense")]
    [RequestSizeLimit(16 * 1024)]
    public async Task<IActionResult> Create(CancellationToken ct)
    {
        if (!await AuthorizeAsync(ct)) return Text(Unauthorized401, 401);
        var fields = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
        foreach (var (k, v) in Request.Query) fields[k] = v.ToString();
        try
        {
            if (Request.HasFormContentType)
            {
                foreach (var (k, v) in await Request.ReadFormAsync(ct)) fields[k] = v.ToString();
            }
            else if (Request.ContentLength is not 0)
            {
                using var doc = await JsonDocument.ParseAsync(Request.Body, cancellationToken: ct);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                    foreach (var p in doc.RootElement.EnumerateObject())
                        fields[p.Name] = p.Value.ValueKind switch
                        {
                            JsonValueKind.String => p.Value.GetString(),
                            JsonValueKind.Number => p.Value.GetRawText(),
                            JsonValueKind.Null => null,
                            _ => p.Value.GetRawText(),
                        };
            }
        }
        catch (JsonException)
        {
            return Text("El cuerpo no es un JSON válido.", 400);
        }

        var input = new FinanceQuickExpense(
            fields.GetValueOrDefault("amount") ?? fields.GetValueOrDefault("importe"),
            fields.GetValueOrDefault("category") ?? fields.GetValueOrDefault("categoria"),
            fields.GetValueOrDefault("account") ?? fields.GetValueOrDefault("cuenta"),
            fields.GetValueOrDefault("note") ?? fields.GetValueOrDefault("concepto"),
            fields.GetValueOrDefault("merchant") ?? fields.GetValueOrDefault("comercio"),
            fields.GetValueOrDefault("date") ?? fields.GetValueOrDefault("fecha"),
            fields.GetValueOrDefault("kind") ?? fields.GetValueOrDefault("tipo"),
            fields.GetValueOrDefault("target") ?? fields.GetValueOrDefault("opcion"),
            fields.GetValueOrDefault("to") ?? fields.GetValueOrDefault("destino"),
            fields.GetValueOrDefault("card") ?? fields.GetValueOrDefault("tarjeta"));
        try
        {
            var result = await _finance.QuickExpenseAsync(input, ct);
            return Text(result.Message);
        }
        catch (ArgumentException ex)
        {
            return Text(ex.Message, 400);
        }
    }

    /// <summary>
    /// Cambia la categoría del último gasto o ingreso apuntado (en los últimos 30 minutos). Para el paso opcional del
    /// atajo que pregunta la categoría cuando el comercio es nuevo. Campo: category (o categoria).
    /// </summary>
    [HttpPost("expense/last")]
    [RequestSizeLimit(4 * 1024)]
    public async Task<IActionResult> SetLastCategory(CancellationToken ct)
    {
        if (!await AuthorizeAsync(ct)) return Text(Unauthorized401, 401);
        string? category = Request.Query["category"].FirstOrDefault() ?? Request.Query["categoria"].FirstOrDefault();
        try
        {
            if (category is null && Request.HasFormContentType)
            {
                var form = await Request.ReadFormAsync(ct);
                category = form["category"].FirstOrDefault() ?? form["categoria"].FirstOrDefault();
            }
            else if (category is null && Request.ContentLength is not 0)
            {
                using var doc = await JsonDocument.ParseAsync(Request.Body, cancellationToken: ct);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                    foreach (var p in doc.RootElement.EnumerateObject())
                        if ((p.Name.Equals("category", StringComparison.OrdinalIgnoreCase) || p.Name.Equals("categoria", StringComparison.OrdinalIgnoreCase))
                            && p.Value.ValueKind == JsonValueKind.String)
                            category = p.Value.GetString();
            }
            return Text(await _finance.QuickSetLastCategoryAsync(category, ct));
        }
        catch (JsonException) { return Text("El cuerpo no es un JSON válido.", 400); }
        catch (ArgumentException ex) { return Text(ex.Message, 400); }
    }
}
