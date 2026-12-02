using Compas.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace Compas.Api.Controllers;

public record PushKeysInput(string P256dh, string Auth);
public record PushSubscribeInput(string Endpoint, PushKeysInput Keys, string? Label);
public record PushUnsubscribeInput(string Endpoint);
public record PushStatusDto(bool Configured, string? PublicKey, int Devices);

/// <summary>Notificaciones push: estado, alta y baja del dispositivo actual y aviso de prueba.</summary>
[ApiController]
[Route("api/push")]
public class PushController : ControllerBase
{
    private readonly PushService _push;

    public PushController(PushService push) => _push = push;

    [HttpGet]
    public async Task<PushStatusDto> Status(CancellationToken ct) =>
        new(_push.Configured, _push.Configured ? _push.PublicKey : null, await _push.CountDevicesAsync(ct));

    [HttpPost("subscribe")]
    public async Task<IActionResult> Subscribe(PushSubscribeInput input, CancellationToken ct)
    {
        if (!_push.Configured) return BadRequest("Las notificaciones no están configuradas en el servidor.");
        try
        {
            await _push.SubscribeAsync(input.Endpoint, input.Keys?.P256dh ?? "", input.Keys?.Auth ?? "", input.Label, ct);
            return NoContent();
        }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
    }

    [HttpPost("unsubscribe")]
    public async Task<IActionResult> Unsubscribe(PushUnsubscribeInput input, CancellationToken ct)
    {
        await _push.UnsubscribeAsync(input.Endpoint, ct);
        return NoContent();
    }

    [HttpPost("test")]
    public async Task<IActionResult> Test(CancellationToken ct)
    {
        var sent = await _push.SendAsync(new PushNotification("🔔 Notificaciones activadas", "Así te avisará Compás.", "/perfil", "test"), ct);
        if (sent > 0) return Ok(new { sent });
        return BadRequest(await _push.CountDevicesAsync(ct) > 0
            ? "No se pudo entregar la notificación. Inténtalo de nuevo en un momento."
            : "No hay ningún dispositivo que reciba notificaciones.");
    }
}
