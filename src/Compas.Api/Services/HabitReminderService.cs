using System.Globalization;
using Compas.Api.Data;
using Compas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Compas.Api.Services;

/// <summary>Un aviso que toca mandar (o que se mandaría, en una prueba).</summary>
public record HabitReminderDto(int UserId, string Key, string Title, string Body, int Delivered);

/// <summary>
/// Avisos de hábitos, pensados para ejecutarse cada minuto desde una tarea programada (pg_cron en Supabase):
/// las alarmas de cada hábito a su hora y, a las 22:45, el resumen de los hábitos que quedan sin cumplir.
/// Cada aviso se manda una sola vez al día (tabla ReminderLogs).
/// </summary>
public class HabitReminderService
{
    /// <summary>Hora del resumen de la noche (hora local).</summary>
    public static readonly TimeSpan SummaryAt = new(22, 45, 0);
    /// <summary>Margen para que una ejecución retrasada de la tarea no pierda el aviso.</summary>
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(15);

    private readonly CompasDbContext _db;
    private readonly CurrentUser _user;
    private readonly PushService _push;
    private readonly ILogger<HabitReminderService> _log;

    public HabitReminderService(CompasDbContext db, CurrentUser user, PushService push, ILogger<HabitReminderService> log)
    {
        _db = db;
        _user = user;
        _push = push;
        _log = log;
    }

    // Sin separador de miles, como en la app (el servidor no carga culturas regionales).
    private static string Num(int n) => n.ToString(CultureInfo.InvariantCulture);

    private static string Progress(Habit h, int count) =>
        $"{Num(count)}/{Num(h.Target)}{(h.Unit is null ? "" : " " + h.Unit)}";

    /// <summary>
    /// Decide qué avisos tocan ahora (<paramref name="now"/> en hora local) y los manda. Con <paramref name="dryRun"/>
    /// solo los devuelve, sin enviar ni apuntar nada.
    /// </summary>
    public async Task<List<HabitReminderDto>> RunAsync(DateTime now, bool dryRun, CancellationToken ct)
    {
        var today = now.Date;
        var time = now.TimeOfDay;
        var summaryDue = time >= SummaryAt && time < SummaryAt + Window;

        // Sin usuario en la petición: se lee todo y se agrupa por usuario.
        var habits = await _db.Habits.IgnoreQueryFilters().AsNoTracking()
            .Where(h => !h.IsArchived && h.StartDate <= today).ToListAsync(ct);
        habits = habits.Where(h => HabitService.Scheduled(h, today)).ToList();
        if (!summaryDue) habits = habits.Where(h => !string.IsNullOrEmpty(h.Reminders)).ToList();
        if (habits.Count == 0) return [];

        var ids = habits.Select(h => h.Id).ToList();
        var counts = await _db.HabitLogs.IgnoreQueryFilters().AsNoTracking()
            .Where(l => ids.Contains(l.HabitId) && l.Date == today)
            .ToDictionaryAsync(l => l.HabitId, l => l.Count, ct);
        var sentToday = (await _db.ReminderLogs.IgnoreQueryFilters().AsNoTracking()
                .Where(r => r.Date == today).Select(r => new { r.UserId, r.Key }).ToListAsync(ct))
            .Select(r => (r.UserId, r.Key)).ToHashSet();

        var due = new List<(int UserId, string Key, PushNotification Message)>();
        foreach (var group in habits.GroupBy(h => h.UserId))
        {
            foreach (var h in group.OrderBy(h => h.SortOrder))
            {
                var count = counts.GetValueOrDefault(h.Id);
                var done = HabitService.Done(h, count);
                foreach (var t in HabitService.ReminderTimes(h))
                {
                    if (!TimeSpan.TryParseExact(t, @"hh\:mm", CultureInfo.InvariantCulture, out var at)) continue;
                    if (time < at || time >= at + Window) continue;
                    var key = $"h{h.Id}@{t}";
                    if (sentToday.Contains((h.UserId, key))) continue;
                    // Construir: si ya está hecho, no hace falta recordarlo. Dejar: el aviso ayuda a no recaer.
                    if (h.Kind == "build" && done) continue;
                    var body = h.Kind == "quit"
                        ? count > h.Target
                            ? $"Hoy llevas {Progress(h, count)}: te has pasado del máximo. Mañana más."
                            : h.Target == 0 ? "Recuerda: hoy, nada. Sigue así." : $"Llevas {Progress(h, count)}. No te pases del máximo."
                        : count == 0 ? $"Te toca. Objetivo de hoy: {Num(h.Target)}{(h.Unit is null ? "" : " " + h.Unit)}." : $"Te toca. Llevas {Progress(h, count)}.";
                    due.Add((h.UserId, key, new PushNotification($"⏰ {h.Emoji} {h.Name}", body, "/habitos", $"habit-{h.Id}")));
                }
            }

            if (summaryDue && !sentToday.Contains((group.Key, "pending")))
            {
                // Solo los de construir que faltan: uno de dejar está cumplido mientras no te pases, y si te pasaste ya no tiene arreglo.
                var pending = group.Where(h => h.Kind == "build" && !HabitService.Done(h, counts.GetValueOrDefault(h.Id)))
                    .OrderBy(h => h.SortOrder).ToList();
                if (pending.Count > 0)
                {
                    var names = string.Join(", ", pending.Take(4).Select(h => $"{h.Name} ({Progress(h, counts.GetValueOrDefault(h.Id))})"));
                    if (pending.Count > 4) names += $" y {pending.Count - 4} más";
                    var title = pending.Count == 1 ? "Te queda 1 hábito por cumplir" : $"Te quedan {pending.Count} hábitos por cumplir";
                    due.Add((group.Key, "pending", new PushNotification($"🌙 {title}", names + ".", "/habitos", "habits-pending")));
                }
            }
        }

        var result = new List<HabitReminderDto>();
        foreach (var (userId, key, message) in due)
        {
            var delivered = 0;
            if (!dryRun)
            {
                // Primero se apunta y luego se manda: si dos ejecuciones coinciden, la segunda choca con el índice único y no repite.
                _db.ReminderLogs.Add(new ReminderLog { UserId = userId, Key = key, Date = today });
                try
                {
                    await _db.SaveChangesAsync(ct);
                }
                catch (DbUpdateException)
                {
                    _db.ChangeTracker.Clear();
                    continue;
                }
                _user.Set(userId);
                delivered = await _push.SendAsync(message, ct);
                _log.LogInformation("Aviso de hábitos {Key} para el usuario {User}: {Delivered} dispositivos.", key, userId, delivered);
            }
            result.Add(new HabitReminderDto(userId, key, message.Title, message.Body, delivered));
        }
        return result;
    }
}
