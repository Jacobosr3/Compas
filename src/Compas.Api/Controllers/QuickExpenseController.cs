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

    private static ContentResult Text(string text, int status = 200) =>
        new() { Content = text, ContentType = "text/plain; charset=utf-8", StatusCode = status };

    /// <summary>Categorías de gasto, una por línea (para «Elegir de la lista» en el atajo).</summary>
    [HttpGet("expense/categories")]
    public async Task<IActionResult> Categories(CancellationToken ct)
    {
        if (!await AuthorizeAsync(ct)) return Text("Token del atajo no válido. Créalo en Perfil → Atajo de gastos.", 401);
        var (cats, _) = await _finance.QuickOptionsAsync(ct);
        return Text(string.Join("\n", cats));
    }

    /// <summary>Cuentas activas, una por línea.</summary>
    [HttpGet("expense/accounts")]
    public async Task<IActionResult> Accounts(CancellationToken ct)
    {
        if (!await AuthorizeAsync(ct)) return Text("Token del atajo no válido. Créalo en Perfil → Atajo de gastos.", 401);
        var (_, accs) = await _finance.QuickOptionsAsync(ct);
        return Text(string.Join("\n", accs));
    }

    /// <summary>
    /// Apunta un gasto. Campos (JSON, formulario o query): amount (obligatorio), category, account, note, merchant, date (yyyy-MM-dd).
    /// Devuelve un mensaje como «Apuntado: 12,50 € en Supermercado · Banco».
    /// </summary>
    [HttpPost("expense")]
    [RequestSizeLimit(16 * 1024)]
    public async Task<IActionResult> Create(CancellationToken ct)
    {
        if (!await AuthorizeAsync(ct)) return Text("Token del atajo no válido. Créalo en Perfil → Atajo de gastos.", 401);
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
            fields.GetValueOrDefault("date") ?? fields.GetValueOrDefault("fecha"));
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
}
