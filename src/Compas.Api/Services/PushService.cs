using System.Net;
using System.Text.Json;
using Compas.Api.Data;
using Compas.Api.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;
using Lib.Net.Http.WebPush;
using Lib.Net.Http.WebPush.Authentication;

namespace Compas.Api.Services;

/// <summary>Contenido de una notificación; el service worker de la app (sw.js) la muestra y, al tocarla, abre <see cref="Url"/>.</summary>
public record PushNotification(string Title, string Body, string? Url = null, string? Tag = null);

/// <summary>Suscripciones de los dispositivos del usuario de la sesión y envío de notificaciones push (Web Push con VAPID).</summary>
public class PushService
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    /// <summary>Tras avisar de comidas analizadas, no se vuelve a avisar en este tiempo (Claude suele analizar varias seguidas).</summary>
    private static readonly TimeSpan MealsCooldown = TimeSpan.FromMinutes(5);

    private readonly CompasDbContext _db;
    private readonly CurrentUser _user;
    private readonly PushOptions _options;
    private readonly IMemoryCache _cache;
    private readonly ILogger<PushService> _log;
    private readonly IHttpClientFactory _http;

    public PushService(CompasDbContext db, CurrentUser user, IOptions<PushOptions> options, IMemoryCache cache, ILogger<PushService> log,
        IHttpClientFactory http)
    {
        _http = http;
        _db = db;
        _user = user;
        _options = options.Value;
        _cache = cache;
        _log = log;
    }

    public bool Configured => _options.Configured;
    public string PublicKey => _options.PublicKey;

    public async Task<int> CountDevicesAsync(CancellationToken ct) => await _db.PushDevices.CountAsync(ct);

    /// <summary>Guarda (o actualiza) la suscripción de este dispositivo. Si el endpoint era de otra cuenta, pasa a esta.</summary>
    public async Task SubscribeAsync(string endpoint, string p256dh, string auth, string? label, CancellationToken ct)
    {
        if (!Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps || endpoint.Length > 1000)
            throw new ArgumentException("Suscripción no válida.");
        if (string.IsNullOrWhiteSpace(p256dh) || string.IsNullOrWhiteSpace(auth) || p256dh.Length > 200 || auth.Length > 100)
            throw new ArgumentException("Faltan las claves de la suscripción.");

        // Sin filtro de usuario: el mismo navegador pudo estar suscrito con otra cuenta; un endpoint solo pertenece a una.
        var existing = await _db.PushDevices.IgnoreQueryFilters().FirstOrDefaultAsync(d => d.Endpoint == endpoint, ct);
        if (existing is null)
        {
            existing = new PushDevice { Endpoint = endpoint };
            _db.PushDevices.Add(existing);
        }
        existing.UserId = _user.UserId;
        existing.P256dh = p256dh;
        existing.Auth = auth;
        existing.Label = string.IsNullOrWhiteSpace(label) ? null : label.Trim()[..Math.Min(label.Trim().Length, 100)];
        await _db.SaveChangesAsync(ct);
    }

    public async Task UnsubscribeAsync(string endpoint, CancellationToken ct)
    {
        var d = await _db.PushDevices.FirstOrDefaultAsync(x => x.Endpoint == endpoint, ct);
        if (d is null) return;
        _db.PushDevices.Remove(d);
        await _db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// Envía la notificación a todos los dispositivos del usuario de la sesión. Devuelve a cuántos llegó. Los dispositivos
    /// cuya suscripción ya no existe (404/410) se borran. Nunca lanza por fallos de envío: un aviso no debe romper la operación.
    /// </summary>
    public async Task<int> SendAsync(PushNotification message, CancellationToken ct)
    {
        if (!Configured) return 0;
        var devices = await _db.PushDevices.ToListAsync(ct);
        if (devices.Count == 0) return 0;

        // aes128gcm (RFC 8291), el cifrado que exigen Apple (iPhone), Google y Mozilla.
        using var vapid = new VapidAuthentication(_options.PublicKey, _options.PrivateKey) { Subject = _options.Subject };
        var client = new PushServiceClient(_http.CreateClient("push")) { DefaultAuthentication = vapid, AutoRetryAfter = false };
        var payload = JsonSerializer.Serialize(new
        {
            title = message.Title,
            body = message.Body,
            url = message.Url ?? "/",
            tag = message.Tag
        }, Json);

        var sent = 0;
        foreach (var d in devices)
        {
            var subscription = new PushSubscription { Endpoint = d.Endpoint };
            subscription.SetKey(PushEncryptionKeyName.P256DH, d.P256dh);
            subscription.SetKey(PushEncryptionKeyName.Auth, d.Auth);
            var push = new PushMessage(payload) { TimeToLive = 24 * 3600, Topic = message.Tag, Urgency = PushMessageUrgency.Normal };
            try
            {
                await client.RequestPushMessageDeliveryAsync(subscription, push, ct);
                d.LastSentAt = DateTime.UtcNow;
                sent++;
            }
            catch (PushServiceClientException ex) when (ex.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone)
            {
                _db.PushDevices.Remove(d); // el usuario desinstaló la app o revocó el permiso
            }
            catch (Exception ex) when (ex is PushServiceClientException or HttpRequestException or TaskCanceledException)
            {
                _log.LogWarning(ex, "No se pudo enviar la notificación push al dispositivo {Id}.", d.Id);
            }
        }
        await _db.SaveChangesAsync(ct);
        return sent;
    }

    /// <summary>Aviso de comidas analizadas por Claude, como mucho uno cada <see cref="MealsCooldown"/> por usuario.</summary>
    public async Task NotifyMealsReadyAsync(CancellationToken ct)
    {
        if (!Configured) return;
        var key = $"push:meals:{_user.UserId}";
        if (_cache.TryGetValue(key, out _)) return;
        _cache.Set(key, true, MealsCooldown);

        var proposed = await _db.MealLogs.CountAsync(m => m.Status == MealStatus.Proposed, ct);
        if (proposed == 0) return;
        var body = proposed == 1
            ? "Claude ha analizado una comida. Toca para revisarla y confirmarla."
            : $"Tienes {proposed} comidas analizadas por Claude. Toca para revisarlas y confirmarlas.";
        await SendAsync(new PushNotification("🍽️ Comidas listas para revisar", body, "/comidas", "meals-review"), ct);
    }
}
