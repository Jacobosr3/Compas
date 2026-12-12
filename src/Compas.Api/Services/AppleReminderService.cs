using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Compas.Api.Data;
using Compas.Api.Dtos;
using Compas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Compas.Api.Services;

/// <summary>
/// Recordatorios de Apple que llegan desde un atajo del iPhone. Cada envío es la foto completa: se actualizan los que
/// vienen y se borran los que ya no están (completados hace tiempo o eliminados en el iPhone).
/// </summary>
public partial class AppleReminderService
{
    private readonly CompasDbContext _db;
    public AppleReminderService(CompasDbContext db) => _db = db;

    private const int MaxItems = 1000;

    public async Task<AppleRemindersDto> ListAsync(CancellationToken ct)
    {
        var sync = await _db.ReminderSyncs.AsNoTracking().FirstOrDefaultAsync(ct);
        var items = await _db.AppleReminders.AsNoTracking()
            .OrderBy(r => r.DueDate == null).ThenBy(r => r.DueDate).ThenBy(r => r.DueTime).ThenBy(r => r.Title)
            .ToListAsync(ct);
        return new AppleRemindersDto(
            sync is null ? null : DateTime.SpecifyKind(sync.LastSyncAt, DateTimeKind.Utc).ToString("o", CultureInfo.InvariantCulture),
            items.Select(ToDto).ToList());
    }

    private static AppleReminderDto ToDto(AppleReminder r) =>
        new(r.Id, r.Title, r.Notes, r.ListName, r.DueDate?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), r.DueTime, r.IsCompleted);

    /// <summary>Sustituye los recordatorios del usuario por los recibidos. Devuelve el texto para la notificación del atajo.</summary>
    public async Task<string> SyncAsync(List<ReminderSyncItem> incoming, CancellationToken ct)
    {
        if (incoming.Count > MaxItems) throw new ArgumentException($"Demasiados recordatorios (máximo {MaxItems}).");
        var now = DateTime.UtcNow;
        var parsed = new Dictionary<string, AppleReminder>();
        foreach (var i in incoming)
        {
            var title = Clean(i.Title, 300);
            if (title is null) continue;
            var list = Clean(i.List, 100);
            var (date, time) = ParseDue(i.Due);
            var created = Clean(i.Created, 60);
            var key = Hash(created is not null ? $"{created}|{list}|{title}" : $"{list}|{title}|{i.Due}");
            parsed[key] = new AppleReminder
            {
                Key = key, Title = title, Notes = Clean(i.Notes, 1000), ListName = list,
                DueDate = date, DueTime = time, IsCompleted = i.Completed, SyncedAt = now,
            };
        }

        var existing = await _db.AppleReminders.ToListAsync(ct);
        var byKey = existing.ToDictionary(r => r.Key);
        foreach (var (key, r) in parsed)
        {
            if (byKey.TryGetValue(key, out var e))
            {
                e.Title = r.Title; e.Notes = r.Notes; e.ListName = r.ListName; e.DueDate = r.DueDate;
                e.DueTime = r.DueTime; e.IsCompleted = r.IsCompleted; e.SyncedAt = now;
            }
            else _db.AppleReminders.Add(r);
        }
        _db.AppleReminders.RemoveRange(existing.Where(e => !parsed.ContainsKey(e.Key)));

        var sync = await _db.ReminderSyncs.FirstOrDefaultAsync(ct);
        if (sync is null) _db.ReminderSyncs.Add(sync = new ReminderSync());
        sync.LastSyncAt = now;
        sync.Count = parsed.Count;
        await _db.SaveChangesAsync(ct);

        var today = DateTime.Today;
        var pending = parsed.Values.Where(r => !r.IsCompleted).ToList();
        var forToday = pending.Count(r => r.DueDate == today);
        var overdue = pending.Count(r => r.DueDate < today);
        var text = $"🔔 {pending.Count} {(pending.Count == 1 ? "recordatorio pendiente" : "recordatorios pendientes")} en Compás";
        if (forToday > 0) text += $" · {forToday} para hoy";
        if (overdue > 0) text += $" · {overdue} {(overdue == 1 ? "vencido" : "vencidos")}";
        return text;
    }

    private static string? Clean(string? s, int max)
    {
        s = s?.Trim();
        if (string.IsNullOrEmpty(s)) return null;
        return s.Length > max ? s[..max] : s;
    }

    private static string Hash(string s) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s)))[..40].ToLowerInvariant();

    private static readonly string[] Months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}")]
    private static partial Regex IsoRx();

    [GeneratedRegex(@"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[ ,]+(?:a las\s+)?(\d{1,2})[:.](\d{2}))?")]
    private static partial Regex SlashDateRx();

    [GeneratedRegex(@"^(\d{1,2})\s+(?:de\s+)?([a-záéíóú]+)\.?\s+(?:de\s+)?(\d{4})(?:[ ,]+(?:a las\s+)?(\d{1,2})[:.](\d{2}))?", RegexOptions.IgnoreCase)]
    private static partial Regex WordDateRx();

    /// <summary>
    /// Fecha de vencimiento: ISO 8601 (lo recomendado en el atajo) o el formato en español del iPhone ("12 dic 2026, 9:00",
    /// "12/12/2026 9:00"). Las 00:00 se toman como recordatorio de todo el día.
    /// </summary>
    public static (DateTime? Date, string? Time) ParseDue(string? raw)
    {
        raw = raw?.Trim();
        if (string.IsNullOrEmpty(raw)) return (null, null);
        DateTime local;
        bool hasTime;
        if (IsoRx().IsMatch(raw) && DateTimeOffset.TryParse(raw, CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out var dto))
        {
            local = raw.Length <= 10 ? dto.DateTime : dto.ToLocalTime().DateTime;
            hasTime = raw.Length > 10;
        }
        else if (SlashDateRx().Match(raw) is { Success: true } m)
        {
            var y = int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture);
            if (y < 100) y += 2000;
            local = SafeDate(y, int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture), int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture), m.Groups[4], m.Groups[5]);
            hasTime = m.Groups[4].Success;
        }
        else if (WordDateRx().Match(raw) is { Success: true } w)
        {
            var mon = w.Groups[2].Value.ToLowerInvariant();
            var idx = Array.FindIndex(Months, x => mon.StartsWith(x, StringComparison.Ordinal) || (x == "sep" && mon.StartsWith("sept", StringComparison.Ordinal)));
            if (idx < 0) return (null, null);
            local = SafeDate(int.Parse(w.Groups[3].Value, CultureInfo.InvariantCulture), idx + 1, int.Parse(w.Groups[1].Value, CultureInfo.InvariantCulture), w.Groups[4], w.Groups[5]);
            hasTime = w.Groups[4].Success;
        }
        else return (null, null);

        if (local == DateTime.MinValue) return (null, null);
        var time = hasTime && (local.Hour != 0 || local.Minute != 0) ? local.ToString("HH:mm", CultureInfo.InvariantCulture) : null;
        return (local.Date, time);
    }

    private static DateTime SafeDate(int y, int mo, int d, Group h, Group mi)
    {
        try
        {
            var hour = h.Success ? int.Parse(h.Value, CultureInfo.InvariantCulture) : 0;
            var min = mi.Success ? int.Parse(mi.Value, CultureInfo.InvariantCulture) : 0;
            return new DateTime(y, mo, d, hour % 24, min % 60, 0);
        }
        catch (ArgumentOutOfRangeException) { return DateTime.MinValue; }
    }

    /// <summary>
    /// Lee lo que manda el atajo. Admite JSON (<c>{"items":[{title,due,list,completed,created,notes}]}</c>, una lista
    /// directa o <c>{"text": "..."}</c>) o texto: bloques que empiezan por una línea «@@» con título, vencimiento, lista,
    /// completado, creación y notas (las notas pueden ocupar varias líneas).
    /// </summary>
    public static List<ReminderSyncItem> ParseBody(string body)
    {
        body = body.Trim();
        if (body.StartsWith('{') || body.StartsWith('['))
        {
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            if (root.ValueKind == JsonValueKind.Array) return root.EnumerateArray().Select(FromJson).OfType<ReminderSyncItem>().ToList();
            foreach (var p in root.EnumerateObject())
            {
                var name = p.Name.ToLowerInvariant();
                if (name is "items" or "recordatorios" or "reminders" && p.Value.ValueKind == JsonValueKind.Array)
                    return p.Value.EnumerateArray().Select(FromJson).OfType<ReminderSyncItem>().ToList();
                if (name is "text" or "texto" && p.Value.ValueKind == JsonValueKind.String)
                    return ParseText(p.Value.GetString() ?? "");
            }
            return [];
        }
        return ParseText(body);
    }

    private static ReminderSyncItem? FromJson(JsonElement e)
    {
        if (e.ValueKind != JsonValueKind.Object) return null;
        string? Get(params string[] names)
        {
            foreach (var p in e.EnumerateObject())
                if (names.Contains(p.Name, StringComparer.OrdinalIgnoreCase))
                    return p.Value.ValueKind switch
                    {
                        JsonValueKind.String => p.Value.GetString(),
                        JsonValueKind.True => "true",
                        JsonValueKind.False => "false",
                        JsonValueKind.Number => p.Value.GetRawText(),
                        _ => null,
                    };
            return null;
        }
        var title = Get("title", "titulo", "título", "name");
        if (string.IsNullOrWhiteSpace(title)) return null;
        return new ReminderSyncItem(title, Get("due", "vencimiento", "fecha", "dueDate"), Get("list", "lista"),
            IsYes(Get("completed", "completado", "isCompleted", "done")), Get("created", "creado", "creacion", "creación"), Get("notes", "notas"));
    }

    private static bool IsYes(string? s) =>
        s?.Trim().ToLowerInvariant() is "true" or "1" or "sí" or "si" or "yes" or "verdadero";

    public static List<ReminderSyncItem> ParseText(string text)
    {
        var list = new List<ReminderSyncItem>();
        var lines = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
        List<string>? block = null;
        void Flush()
        {
            if (block is null) return;
            string L(int i) => i < block.Count ? block[i].Trim() : "";
            var title = L(0);
            if (title.Length > 0)
            {
                var notes = block.Count > 5 ? string.Join("\n", block.Skip(5)).Trim() : "";
                list.Add(new ReminderSyncItem(title, L(1), L(2), IsYes(L(3)), L(4), notes.Length > 0 ? notes : null));
            }
            block = null;
        }
        foreach (var line in lines)
        {
            if (line.Trim() == "@@") { Flush(); block = []; continue; }
            block?.Add(line);
        }
        Flush();
        return list;
    }
}
