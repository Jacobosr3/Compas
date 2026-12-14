using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Compas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Compas.Api.Controllers;

/// <summary>
/// Atajo de Salud del iPhone: guarda los pasos del día (sustituye lo que hubiera). Mismo token que el atajo de
/// movimientos (cmf_...) en "Authorization: Bearer". Responde texto plano para la notificación.
/// </summary>
[ApiController]
[AllowAnonymous]
[EnableRateLimiting("quick")]
[Route("api/quick/steps")]
public partial class QuickStepsController : ControllerBase
{
    private readonly ApiTokenService _tokens;
    private readonly ActivityService _activities;
    private readonly CurrentUser _currentUser;

    public QuickStepsController(ApiTokenService tokens, ActivityService activities, CurrentUser currentUser)
    {
        _tokens = tokens;
        _activities = activities;
        _currentUser = currentUser;
    }

    private static ContentResult Text(string text, int status = 200) =>
        new() { Content = text, ContentType = "text/plain; charset=utf-8", StatusCode = status };

    [GeneratedRegex(@"\d[\d.,\s]*")]
    private static partial Regex NumberRx();

    /// <summary>
    /// Campos (query, formulario o JSON): <c>steps</c> (o <c>pasos</c>), p. ej. «8432», «8.432» o «8432,4», y opcional
    /// <c>date</c> (o <c>fecha</c>) yyyy-MM-dd o en ISO 8601; sin fecha, hoy.
    /// </summary>
    [HttpPost]
    [RequestSizeLimit(8 * 1024)]
    public async Task<IActionResult> Set(CancellationToken ct)
    {
        var header = Request.Headers.Authorization.ToString();
        var token = header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? header["Bearer ".Length..].Trim() : null;
        var userId = await _tokens.ResolveUserAsync(token, ct, ApiTokenService.ExpensePrefix);
        if (userId is null)
        {
            Response.Headers.WWWAuthenticate = "Bearer";
            return Text("Token del atajo no válido. Créalo en Perfil → Atajo de movimientos.", 401);
        }
        _currentUser.Set(userId.Value);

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
                        fields[p.Name] = p.Value.ValueKind == JsonValueKind.String ? p.Value.GetString() : p.Value.GetRawText();
            }
        }
        catch (JsonException)
        {
            return Text("El cuerpo no es un JSON válido.", 400);
        }

        var raw = fields.GetValueOrDefault("steps") ?? fields.GetValueOrDefault("pasos");
        if (string.IsNullOrWhiteSpace(raw)) return Text("Faltan los pasos (campo «steps»).", 400);
        var steps = ParseSteps(raw);
        if (steps is null) return Text($"Pasos no válidos: «{raw}».", 400);

        var date = DateTime.Today;
        var rawDate = fields.GetValueOrDefault("date") ?? fields.GetValueOrDefault("fecha");
        if (!string.IsNullOrWhiteSpace(rawDate))
        {
            var s = rawDate.Trim();
            if (s.Length >= 10 && DateTime.TryParseExact(s[..10], "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)) date = d;
            else if (DateTime.TryParseExact(s, ["d/M/yyyy", "d/M/yy", "d-M-yyyy"], CultureInfo.InvariantCulture, DateTimeStyles.None, out var d2)) date = d2;
            else return Text($"Fecha no válida: «{rawDate}». Usa yyyy-MM-dd.", 400);
        }

        try
        {
            return Text(await _activities.SetStepsAsync(date, steps.Value, ct));
        }
        catch (ArgumentException ex) { return Text(ex.Message, 400); }
    }

    /// <summary>«8432», «8.432», «8,432», «8 432» o «8432,6» (Salud da decimales al sumar) → 8432 / 8433.</summary>
    internal static int? ParseSteps(string raw)
    {
        var m = NumberRx().Match(raw);
        if (!m.Success) return null;
        var s = m.Value.Trim().Replace(" ", "").Replace(" ", "");
        // Un separador seguido de exactamente 3 cifras al final es de miles; si no, es decimal.
        var last = s.LastIndexOfAny(['.', ',']);
        if (last >= 0 && s.Length - last - 1 != 3) s = s[..last].Replace(".", "").Replace(",", "") + "." + s[(last + 1)..];
        else s = s.Replace(".", "").Replace(",", "");
        return double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && v >= 0
            ? (int)Math.Round(v, MidpointRounding.AwayFromZero) : null;
    }
}
