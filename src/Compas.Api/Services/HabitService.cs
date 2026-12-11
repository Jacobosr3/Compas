using System.Globalization;
using System.Text.RegularExpressions;
using Compas.Api.Data;
using Compas.Api.Dtos;
using Compas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Compas.Api.Services;

/// <summary>Hábitos para construir o dejar: semana, contador por día, rachas y estadísticas.</summary>
public partial class HabitService
{
    private readonly CompasDbContext _db;
    public HabitService(CompasDbContext db) => _db = db;

    public static readonly string[] Kinds = ["build", "quit"];
    public static readonly string[] Times = ["any", "morning", "afternoon", "night"];

    [GeneratedRegex("^#[0-9a-fA-F]{6}$")]
    private static partial Regex ColorRx();

    private static string D(DateTime d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>Lunes = 0 … domingo = 6.</summary>
    private static int Dow(DateTime d) => ((int)d.DayOfWeek + 6) % 7;

    public static DateTime WeekStart(DateTime d) => d.Date.AddDays(-Dow(d));

    /// <summary>Horas de aviso del hábito, ordenadas.</summary>
    internal static List<string> ReminderTimes(Habit h) =>
        string.IsNullOrWhiteSpace(h.Reminders) ? [] : h.Reminders.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();

    private static string? NormalizeReminders(List<string>? times)
    {
        if (times is null) return null;
        var list = new List<string>();
        foreach (var t in times)
        {
            if (string.IsNullOrWhiteSpace(t)) continue;
            if (!TimeOnly.TryParseExact(t.Trim(), ["HH:mm", "H:mm"], CultureInfo.InvariantCulture, DateTimeStyles.None, out var time))
                throw new ArgumentException($"Hora de alarma no válida: «{t}».");
            var v = time.ToString("HH:mm", CultureInfo.InvariantCulture);
            if (!list.Contains(v)) list.Add(v);
        }
        if (list.Count > 5) throw new ArgumentException("Como mucho 5 alarmas por hábito.");
        list.Sort(StringComparer.Ordinal);
        return list.Count == 0 ? null : string.Join(",", list);
    }

    internal static bool Scheduled(Habit h, DateTime d) => d.Date >= h.StartDate.Date && (h.DaysMask & (1 << Dow(d))) != 0;

    /// <summary>Construir: llegar al objetivo. Dejar: no pasarse del límite.</summary>
    internal static bool Done(Habit h, int count) => h.Kind == "quit" ? count <= h.Target : count >= h.Target;

    /// <summary>
    /// Días seguidos cumplidos hasta hoy (los días que no tocan no cuentan ni rompen).
    /// Un hábito de construir sin cumplir hoy no rompe la racha: aún hay tiempo.
    /// </summary>
    internal static int Streak(Habit h, IReadOnlyDictionary<DateTime, int> counts, DateTime today)
    {
        var streak = 0;
        for (var d = today; d >= h.StartDate.Date; d = d.AddDays(-1))
        {
            if (!Scheduled(h, d)) continue;
            var c = counts.TryGetValue(d, out var v) ? v : 0;
            if (Done(h, c)) streak++;
            else if (d == today) continue;
            else break;
        }
        return streak;
    }

    private async Task<Dictionary<int, Dictionary<DateTime, int>>> CountsSinceAsync(List<Habit> habits, CancellationToken ct)
    {
        if (habits.Count == 0) return [];
        var ids = habits.Select(h => h.Id).ToList();
        var from = habits.Min(h => h.StartDate.Date);
        var logs = await _db.HabitLogs.AsNoTracking().Where(l => ids.Contains(l.HabitId) && l.Date >= from)
            .Select(l => new { l.HabitId, l.Date, l.Count }).ToListAsync(ct);
        return logs.GroupBy(l => l.HabitId).ToDictionary(g => g.Key, g => g.ToDictionary(l => l.Date.Date, l => l.Count));
    }

    public async Task<HabitWeekDto> WeekAsync(DateTime anyDay, CancellationToken ct)
    {
        var today = DateTime.Today;
        var start = WeekStart(anyDay);
        var end = start.AddDays(6);
        var habits = await _db.Habits.AsNoTracking().Where(h => !h.IsArchived).OrderBy(h => h.SortOrder).ThenBy(h => h.Id).ToListAsync(ct);
        var all = await CountsSinceAsync(habits, ct);
        var ids = habits.Select(h => h.Id).ToList();
        var notes = (await _db.HabitLogs.AsNoTracking()
                .Where(l => ids.Contains(l.HabitId) && l.Date >= start && l.Date <= end && l.Note != null && l.Note != "")
                .Select(l => new { l.HabitId, l.Date, l.Note }).ToListAsync(ct))
            .GroupBy(l => l.HabitId).ToDictionary(g => g.Key, g => g.ToDictionary(l => D(l.Date), l => l.Note!));

        var dtos = habits.Select(h =>
        {
            var counts = all.GetValueOrDefault(h.Id) ?? [];
            var week = new Dictionary<string, int>();
            for (var d = start; d <= end; d = d.AddDays(1))
                if (counts.TryGetValue(d, out var c) && c != 0) week[D(d)] = c;
            return new HabitDto(h.Id, h.Name, h.Emoji, h.Color, h.Kind, h.Category, h.Target, h.Unit, h.Step, h.TimeOfDay,
                h.DaysMask, h.SortOrder, D(h.StartDate), Streak(h, counts, today), week, notes.GetValueOrDefault(h.Id) ?? [],
                ReminderTimes(h));
        }).ToList();

        var days = new List<HabitDayDto>();
        for (var d = start; d <= end; d = d.AddDays(1))
        {
            var due = habits.Where(h => Scheduled(h, d)).ToList();
            // Los días futuros todavía no se han cumplido (tampoco los de dejar).
            var done = d > today ? 0 : due.Count(h => Done(h, (all.GetValueOrDefault(h.Id) ?? []).GetValueOrDefault(d)));
            days.Add(new HabitDayDto(D(d), due.Count, done));
        }
        return new HabitWeekDto(D(start), D(today), days, dtos);
    }

    private static Habit Apply(Habit h, HabitInput i)
    {
        var name = (i.Name ?? "").Trim();
        if (name.Length is 0 or > 60) throw new ArgumentException("El nombre es obligatorio (máximo 60 caracteres).");
        var kind = string.IsNullOrWhiteSpace(i.Kind) ? "build" : i.Kind.Trim();
        if (!Kinds.Contains(kind)) throw new ArgumentException("Tipo no válido: construir o dejar.");
        var min = kind == "quit" ? 0 : 1;
        if (i.Target < min || i.Target > 100000) throw new ArgumentException(kind == "quit" ? "El límite debe estar entre 0 y 100000." : "El objetivo debe estar entre 1 y 100000.");
        var step = i.Step ?? 1;
        if (step < 1 || step > 100000) throw new ArgumentException("Lo que suma cada vez debe estar entre 1 y 100000.");
        var time = string.IsNullOrWhiteSpace(i.TimeOfDay) ? "any" : i.TimeOfDay.Trim();
        if (!Times.Contains(time)) throw new ArgumentException("Momento del día no válido.");
        var mask = i.DaysMask ?? 127;
        if (mask is < 1 or > 127) throw new ArgumentException("Elige al menos un día de la semana.");
        var color = string.IsNullOrWhiteSpace(i.Color) ? "#2f3a4a" : i.Color.Trim();
        if (!ColorRx().IsMatch(color)) throw new ArgumentException("Color no válido.");
        var emoji = string.IsNullOrWhiteSpace(i.Emoji) ? "✅" : i.Emoji.Trim();
        if (emoji.Length > 16) throw new ArgumentException("Usa un solo emoji.");
        var cat = string.IsNullOrWhiteSpace(i.Category) ? null : i.Category.Trim();
        if (cat?.Length > 30) throw new ArgumentException("La categoría tiene un máximo de 30 caracteres.");
        var unit = string.IsNullOrWhiteSpace(i.Unit) ? null : i.Unit.Trim();
        if (unit?.Length > 12) throw new ArgumentException("La unidad tiene un máximo de 12 caracteres.");
        if (!string.IsNullOrWhiteSpace(i.StartDate))
        {
            if (!WorkoutService.TryParseDate(i.StartDate, out var sd)) throw new ArgumentException("Fecha de inicio no válida.");
            if (sd > DateTime.Today) throw new ArgumentException("La fecha de inicio no puede ser futura.");
            h.StartDate = sd;
        }
        h.Reminders = i.Reminders is null ? h.Reminders : NormalizeReminders(i.Reminders);
        h.Name = name; h.Kind = kind; h.Target = i.Target; h.Step = step; h.TimeOfDay = time; h.DaysMask = mask;
        h.Color = color.ToLowerInvariant(); h.Emoji = emoji; h.Category = cat; h.Unit = unit;
        return h;
    }

    public async Task<int> CreateAsync(HabitInput input, CancellationToken ct)
    {
        var h = Apply(new Habit { StartDate = DateTime.Today }, input);
        h.SortOrder = (await _db.Habits.MaxAsync(x => (int?)x.SortOrder, ct) ?? 0) + 1;
        _db.Habits.Add(h);
        await _db.SaveChangesAsync(ct);
        return h.Id;
    }

    public async Task<bool> UpdateAsync(int id, HabitInput input, CancellationToken ct)
    {
        var h = await _db.Habits.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (h is null) return false;
        Apply(h, input);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<bool> DeleteAsync(int id, CancellationToken ct)
    {
        var h = await _db.Habits.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (h is null) return false;
        _db.HabitLogs.RemoveRange(_db.HabitLogs.Where(l => l.HabitId == id));
        _db.Habits.Remove(h);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    /// <summary>Nuevo orden de la lista: los ids en el orden en que se quieren ver.</summary>
    public async Task ReorderAsync(List<int> ids, CancellationToken ct)
    {
        var habits = await _db.Habits.Where(h => ids.Contains(h.Id)).ToListAsync(ct);
        foreach (var h in habits) h.SortOrder = ids.IndexOf(h.Id) + 1;
        await _db.SaveChangesAsync(ct);
    }

    /// <summary>Guarda el contador o la nota de un día. Devuelve false si el hábito no existe.</summary>
    public async Task<bool> LogAsync(int id, HabitLogInput input, CancellationToken ct)
    {
        var h = await _db.Habits.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (h is null) return false;
        if (!WorkoutService.TryParseDate(input.Date, out var date)) throw new ArgumentException("'date' debe ser yyyy-MM-dd.");
        if (date > DateTime.Today) throw new ArgumentException("No se pueden apuntar días futuros.");
        if (input.Count is < 0 or > 1_000_000) throw new ArgumentException("Contador no válido.");
        var note = input.Note?.Trim();
        if (note?.Length > 500) throw new ArgumentException("La nota tiene un máximo de 500 caracteres.");
        // Apuntar un día anterior al inicio adelanta el inicio, para que cuente.
        if (date < h.StartDate.Date) h.StartDate = date;

        var log = await _db.HabitLogs.FirstOrDefaultAsync(l => l.HabitId == id && l.Date == date, ct);
        if (log is null)
        {
            log = new HabitLog { HabitId = id, Date = date };
            _db.HabitLogs.Add(log);
        }
        if (input.Count is { } c) log.Count = c;
        if (input.Note is not null) log.Note = string.IsNullOrEmpty(note) ? null : note;
        log.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<HabitStatsDto?> StatsAsync(int id, CancellationToken ct)
    {
        var h = await _db.Habits.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
        if (h is null) return null;
        var today = DateTime.Today;
        var counts = (await CountsSinceAsync([h], ct)).GetValueOrDefault(h.Id) ?? [];

        int best = 0, run = 0, doneDays = 0;
        for (var d = h.StartDate.Date; d <= today; d = d.AddDays(1))
        {
            if (!Scheduled(h, d)) continue;
            if (Done(h, counts.GetValueOrDefault(d))) { run++; doneDays++; best = Math.Max(best, run); }
            else if (d != today) run = 0;
        }

        int sched30 = 0, done30 = 0;
        for (var d = today.AddDays(-29); d <= today; d = d.AddDays(1))
        {
            if (!Scheduled(h, d)) continue;
            sched30++;
            if (Done(h, counts.GetValueOrDefault(d))) done30++;
        }

        var last = new List<HabitStatDay>();
        for (var d = today.AddDays(-34); d <= today; d = d.AddDays(1))
        {
            var c = counts.GetValueOrDefault(d);
            var s = Scheduled(h, d);
            last.Add(new HabitStatDay(D(d), c, s, s && Done(h, c)));
        }
        return new HabitStatsDto(Streak(h, counts, today), best, doneDays, sched30, done30, last);
    }

    private static string Norm(string s) =>
        new string(s.Trim().ToLowerInvariant().Normalize(System.Text.NormalizationForm.FormD)
            .Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark).ToArray());

    /// <summary>Nombres de los hábitos activos, en su orden (para «Elegir de la lista» en el atajo).</summary>
    public async Task<List<string>> NamesAsync(CancellationToken ct) =>
        await _db.Habits.AsNoTracking().Where(h => !h.IsArchived).OrderBy(h => h.SortOrder).ThenBy(h => h.Id)
            .Select(h => h.Name).ToListAsync(ct);

    /// <summary>
    /// Suma <paramref name="amount"/> (en la unidad del hábito; sin cantidad, lo que suma cada toque) al contador de hoy
    /// del hábito que se llame <paramref name="name"/> (sin distinguir mayúsculas ni tildes; vale un trozo si solo hay uno).
    /// Una cantidad negativa resta. Devuelve el texto para la notificación del atajo.
    /// </summary>
    public async Task<string> QuickAddAsync(string? name, int? amount, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(name)) throw new ArgumentException("Falta el hábito (campo habit).");
        var habits = await _db.Habits.Where(h => !h.IsArchived).ToListAsync(ct);
        var n = Norm(name);
        var h = habits.FirstOrDefault(x => Norm(x.Name) == n);
        if (h is null)
        {
            var partial = habits.Where(x => Norm(x.Name).Contains(n)).ToList();
            if (partial.Count == 1) h = partial[0];
            else if (partial.Count > 1) throw new ArgumentException($"«{name}» coincide con varios hábitos: {string.Join(", ", partial.Select(x => x.Name))}.");
            else throw new ArgumentException($"No hay ningún hábito llamado «{name}».");
        }
        var add = amount ?? h.Step;
        if (add == 0) throw new ArgumentException("La cantidad no puede ser 0.");
        if (Math.Abs(add) > 1_000_000) throw new ArgumentException("Cantidad no válida.");

        var today = DateTime.Today;
        var log = await _db.HabitLogs.FirstOrDefaultAsync(l => l.HabitId == h.Id && l.Date == today, ct);
        if (log is null)
        {
            log = new HabitLog { HabitId = h.Id, Date = today };
            _db.HabitLogs.Add(log);
        }
        log.Count = Math.Max(0, log.Count + add);
        log.UpdatedAt = DateTime.UtcNow;
        if (today < h.StartDate.Date) h.StartDate = today;
        await _db.SaveChangesAsync(ct);

        var unit = h.Unit is null ? "" : " " + h.Unit;
        var sign = add > 0 ? "+" : "−";
        var state = h.Kind == "quit"
            ? log.Count > h.Target ? " · te has pasado del máximo" : ""
            : log.Count >= h.Target ? " · ¡cumplido!" : $" · faltan {h.Target - log.Count}{unit}";
        return $"{h.Emoji} {h.Name}: {sign}{Math.Abs(add)}{unit} → {log.Count}/{h.Target}{unit}{state}";
    }
}
