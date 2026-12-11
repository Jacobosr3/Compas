using System.Security.Cryptography;
using System.Text;
using Compas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Compas.Api.Controllers;

/// <summary>
/// Tareas que lanza una programación externa (pg_cron en Supabase, cada minuto). Sin sesión: se autentican con la
/// cabecera <c>X-Cron-Secret</c>, que debe coincidir con la variable de entorno <c>Cron__Secret</c>.
/// </summary>
[ApiController]
[AllowAnonymous]
[Route("api/cron")]
public class CronController : ControllerBase
{
    private readonly HabitReminderService _reminders;
    private readonly IConfiguration _config;

    public CronController(HabitReminderService reminders, IConfiguration config)
    {
        _reminders = reminders;
        _config = config;
    }

    private bool Authorized()
    {
        var secret = _config["Cron:Secret"];
        if (string.IsNullOrEmpty(secret)) return false;
        var given = Request.Headers["X-Cron-Secret"].ToString();
        return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(given), Encoding.UTF8.GetBytes(secret));
    }

    /// <summary>
    /// Alarmas de hábitos y resumen de las 22:45. <paramref name="at"/> (yyyy-MM-ddTHH:mm) y <paramref name="dry"/> sirven
    /// para probar: simulan otra hora y no envían nada.
    /// </summary>
    [HttpPost("habits")]
    public async Task<IActionResult> Habits([FromQuery] string? at, [FromQuery] bool dry, CancellationToken ct)
    {
        if (!Authorized()) return NotFound();
        var now = DateTime.Now;
        if (!string.IsNullOrEmpty(at))
        {
            if (!dry) return BadRequest("'at' solo se admite con dry=true.");
            if (!DateTime.TryParse(at, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out now))
                return BadRequest("'at' debe ser yyyy-MM-ddTHH:mm.");
        }
        var sent = await _reminders.RunAsync(now, dry, ct);
        return Ok(new { now = now.ToString("yyyy-MM-dd HH:mm"), sent });
    }
}
