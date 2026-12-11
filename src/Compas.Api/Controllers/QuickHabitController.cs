using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Compas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Compas.Api.Controllers;

/// <summary>
/// Atajo de hábitos del iPhone: suma una cantidad (p. ej. 250 ml de agua) al hábito de hoy sin abrir la app. Usa el
/// mismo token que el atajo de movimientos (cmf_...) en "Authorization: Bearer". Responde texto plano para la notificación.
/// </summary>
[ApiController]
[AllowAnonymous]
[EnableRateLimiting("quick")]
[Route("api/quick/habit")]
public partial class QuickHabitController : ControllerBase
{
    private readonly ApiTokenService _tokens;
    private readonly HabitService _habits;
    private readonly CurrentUser _currentUser;

    public QuickHabitController(ApiTokenService tokens, HabitService habits, CurrentUser currentUser)
    {
        _tokens = tokens;
        _habits = habits;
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

    [GeneratedRegex(@"-?\d+(?:[.,]\d+)?")]
    private static partial Regex NumberRx();

    /// <summary>Hábitos activos, uno por línea (para «Elegir de la lista»).</summary>
    [HttpGet("list")]
    public async Task<IActionResult> List(CancellationToken ct)
    {
        if (!await AuthorizeAsync(ct)) return Text(Unauthorized401, 401);
        var names = await _habits.NamesAsync(ct);
        return names.Count == 0 ? Text("Todavía no tienes hábitos. Créalos en Fitness → Hábitos.", 400) : Text(string.Join("\n", names));
    }

    /// <summary>
    /// Campos (query, formulario o JSON): <c>habit</c> (o <c>habito</c>) con el nombre y <c>amount</c> (o <c>cantidad</c>)
    /// en la unidad del hábito; admite «250», «250 ml» o «0,5». Sin cantidad suma lo de cada toque; negativa, resta.
    /// </summary>
    [HttpPost]
    [RequestSizeLimit(8 * 1024)]
    public async Task<IActionResult> Add(CancellationToken ct)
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
                            JsonValueKind.Null => null,
                            _ => p.Value.GetRawText(),
                        };
            }
        }
        catch (JsonException)
        {
            return Text("El cuerpo no es un JSON válido.", 400);
        }

        var name = fields.GetValueOrDefault("habit") ?? fields.GetValueOrDefault("habito") ?? fields.GetValueOrDefault("hábito");
        var rawAmount = fields.GetValueOrDefault("amount") ?? fields.GetValueOrDefault("cantidad");
        int? amount = null;
        if (!string.IsNullOrWhiteSpace(rawAmount))
        {
            var m = NumberRx().Match(rawAmount);
            if (!m.Success || !double.TryParse(m.Value.Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var d))
                return Text($"Cantidad no válida: «{rawAmount}».", 400);
            amount = (int)Math.Round(d, MidpointRounding.AwayFromZero);
        }
        try
        {
            return Text(await _habits.QuickAddAsync(name, amount, ct));
        }
        catch (ArgumentException ex) { return Text(ex.Message, 400); }
    }
}
