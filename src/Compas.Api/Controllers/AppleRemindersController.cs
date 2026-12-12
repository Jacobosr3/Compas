using Compas.Api.Dtos;
using Compas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Compas.Api.Controllers;

/// <summary>Recordatorios de Apple copiados por el atajo: la app solo los lee.</summary>
[ApiController]
[Route("api/reminders")]
public class AppleRemindersController : ControllerBase
{
    private readonly AppleReminderService _reminders;
    public AppleRemindersController(AppleReminderService reminders) => _reminders = reminders;

    [HttpGet]
    public Task<AppleRemindersDto> List(CancellationToken ct) => _reminders.ListAsync(ct);
}

/// <summary>
/// Atajo del iPhone que copia los recordatorios de Apple a Compás. Usa el token del atajo de movimientos (cmf_...) en
/// "Authorization: Bearer" y responde texto plano para la notificación.
/// </summary>
[ApiController]
[AllowAnonymous]
[EnableRateLimiting("quick")]
[Route("api/quick/reminders")]
public class QuickRemindersController : ControllerBase
{
    private readonly ApiTokenService _tokens;
    private readonly AppleReminderService _reminders;
    private readonly CurrentUser _currentUser;

    public QuickRemindersController(ApiTokenService tokens, AppleReminderService reminders, CurrentUser currentUser)
    {
        _tokens = tokens;
        _reminders = reminders;
        _currentUser = currentUser;
    }

    private static ContentResult Text(string text, int status = 200) =>
        new() { Content = text, ContentType = "text/plain; charset=utf-8", StatusCode = status };

    [HttpPost]
    [RequestSizeLimit(1024 * 1024)]
    public async Task<IActionResult> Sync(CancellationToken ct)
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

        try
        {
            List<ReminderSyncItem> items;
            if (Request.HasFormContentType)
            {
                var form = await Request.ReadFormAsync(ct);
                items = AppleReminderService.ParseBody(form["text"].ToString() is { Length: > 0 } t ? t : form["texto"].ToString());
            }
            else
            {
                using var reader = new StreamReader(Request.Body);
                items = AppleReminderService.ParseBody(await reader.ReadToEndAsync(ct));
            }
            return Text(await _reminders.SyncAsync(items, ct));
        }
        catch (Exception ex) when (ex is ArgumentException or System.Text.Json.JsonException)
        {
            return Text("No se pudieron leer los recordatorios: " + ex.Message, 400);
        }
    }
}
