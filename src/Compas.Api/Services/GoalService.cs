using System.Globalization;
using Compas.Api.Data;
using Compas.Api.Dtos;
using Compas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Compas.Api.Services;

/// <summary>Objetivos semanales, mensuales y anuales, con o sin hábito asociado.</summary>
public class GoalService
{
    private readonly CompasDbContext _db;
    public GoalService(CompasDbContext db) => _db = db;

    public static readonly string[] Periods = ["week", "month", "year"];

    private static string D(DateTime d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    public static DateTime PeriodStart(string period, DateTime d) => period switch
    {
        "month" => new DateTime(d.Year, d.Month, 1),
        "year" => new DateTime(d.Year, 1, 1),
        _ => HabitService.WeekStart(d),
    };

    public static DateTime NextStart(string period, DateTime start) => period switch
    {
        "month" => start.AddMonths(1),
        "year" => start.AddYears(1),
        _ => start.AddDays(7),
    };

    public async Task<GoalPeriodDto> PeriodAsync(string period, DateTime anyDay, CancellationToken ct)
    {
        if (!Periods.Contains(period)) period = "week";
        var start = PeriodStart(period, anyDay);
        var end = NextStart(period, start).AddDays(-1);
        var today = DateTime.Today;

        var goals = await _db.Goals.AsNoTracking()
            .Where(g => g.Period == period && (g.Recurring ? g.StartPeriod <= start : g.StartPeriod == start))
            .OrderBy(g => g.SortOrder).ThenBy(g => g.Id)
            .ToListAsync(ct);

        var habitIds = goals.Where(g => g.HabitId != null).Select(g => g.HabitId!.Value).Distinct().ToList();
        var habits = await _db.Habits.AsNoTracking().Where(h => habitIds.Contains(h.Id)).ToDictionaryAsync(h => h.Id, ct);
        var logs = await _db.HabitLogs.AsNoTracking()
            .Where(l => habitIds.Contains(l.HabitId) && l.Date >= start && l.Date <= end)
            .ToListAsync(ct);
        var goalIds = goals.Select(g => g.Id).ToList();
        var entries = await _db.GoalEntries.AsNoTracking()
            .Where(e => goalIds.Contains(e.GoalId) && e.PeriodStart == start)
            .ToDictionaryAsync(e => e.GoalId, e => e.Value, ct);

        var list = new List<GoalDto>();
        foreach (var g in goals)
        {
            if (g.HabitId is int hid && habits.TryGetValue(hid, out var h))
            {
                var counts = logs.Where(l => l.HabitId == hid).ToDictionary(l => l.Date.Date, l => l.Count);
                int planned = 0, done = 0, open = 0;
                for (var d = start; d <= end; d = d.AddDays(1))
                {
                    if (!HabitService.Scheduled(h, d)) continue;
                    planned++;
                    if (d > today) { open++; continue; }
                    var ok = HabitService.Done(h, counts.GetValueOrDefault(d));
                    if (ok) done++;
                    else if (d == today) open++; // hoy aún puede cumplirse
                }
                var needed = planned == 0 ? 0 : (int)Math.Ceiling(planned * g.ThresholdPct / 100.0);
                var isDone = planned > 0 && done >= needed;
                var failed = !isDone && (planned == 0 ? end < today : done + open < needed);
                list.Add(new GoalDto(g.Id, g.Title, g.Emoji, g.Period, g.Recurring, D(g.StartPeriod),
                    hid, h.Name, h.Emoji, h.Color, g.ThresholdPct, needed, "días", done, planned, isDone, failed));
            }
            else
            {
                var value = entries.GetValueOrDefault(g.Id);
                var isDone = value >= g.Target;
                list.Add(new GoalDto(g.Id, g.Title, g.Emoji, g.Period, g.Recurring, D(g.StartPeriod),
                    null, null, null, null, g.ThresholdPct, g.Target, g.Unit, value, 0, isDone, !isDone && end < today));
            }
        }
        return new GoalPeriodDto(period, D(start), D(end), D(today), list);
    }

    private async Task<Goal> ApplyAsync(Goal g, GoalInput i, CancellationToken ct)
    {
        var title = i.Title?.Trim() ?? "";
        if (title.Length == 0) throw new ArgumentException("Ponle un nombre al objetivo.");
        if (title.Length > 80) throw new ArgumentException("El nombre es demasiado largo (máximo 80).");
        g.Title = title;
        g.Emoji = string.IsNullOrWhiteSpace(i.Emoji) ? "🎯" : i.Emoji.Trim()[..Math.Min(16, i.Emoji.Trim().Length)];
        var period = i.Period ?? g.Period;
        if (!Periods.Contains(period)) throw new ArgumentException("El periodo debe ser week, month o year.");
        g.Period = period;
        g.Recurring = i.Recurring;
        var day = DateTime.Today;
        if (!string.IsNullOrEmpty(i.StartDate) && !WorkoutService.TryParseDate(i.StartDate, out day)) throw new ArgumentException("La fecha debe ser yyyy-MM-dd.");
        g.StartPeriod = PeriodStart(period, day);
        if (i.HabitId is int hid)
        {
            if (!await _db.Habits.AnyAsync(h => h.Id == hid, ct)) throw new ArgumentException("Ese hábito no existe.");
            var pct = i.ThresholdPct ?? 80;
            if (pct is < 1 or > 100) throw new ArgumentException("El porcentaje debe estar entre 1 y 100.");
            g.HabitId = hid;
            g.ThresholdPct = pct;
            g.Target = 1;
            g.Unit = null;
        }
        else
        {
            var target = i.Target ?? 1;
            if (target is < 1 or > 1_000_000) throw new ArgumentException("La meta debe ser un número entre 1 y 1.000.000.");
            g.HabitId = null;
            g.Target = target;
            var unit = i.Unit?.Trim();
            g.Unit = string.IsNullOrEmpty(unit) ? null : unit[..Math.Min(12, unit.Length)];
        }
        return g;
    }

    public async Task<int> CreateAsync(GoalInput input, CancellationToken ct)
    {
        var g = await ApplyAsync(new Goal(), input, ct);
        g.SortOrder = (await _db.Goals.MaxAsync(x => (int?)x.SortOrder, ct) ?? 0) + 1;
        _db.Goals.Add(g);
        await _db.SaveChangesAsync(ct);
        return g.Id;
    }

    public async Task<bool> UpdateAsync(int id, GoalInput input, CancellationToken ct)
    {
        var g = await _db.Goals.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (g is null) return false;
        await ApplyAsync(g, input, ct);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<bool> DeleteAsync(int id, CancellationToken ct)
    {
        var g = await _db.Goals.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (g is null) return false;
        _db.Goals.Remove(g);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    /// <summary>Apunta el progreso de un objetivo sin hábito en el periodo que contiene la fecha.</summary>
    public async Task<bool> SetValueAsync(int id, GoalValueInput input, CancellationToken ct)
    {
        var g = await _db.Goals.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (g is null) return false;
        if (g.HabitId != null) throw new ArgumentException("Este objetivo va con su hábito: se completa solo.");
        if (!WorkoutService.TryParseDate(input.Date, out var d)) throw new ArgumentException("La fecha debe ser yyyy-MM-dd.");
        var start = PeriodStart(g.Period, d);
        var value = Math.Clamp(input.Value, 0, 1_000_000);
        var e = await _db.GoalEntries.FirstOrDefaultAsync(x => x.GoalId == id && x.PeriodStart == start, ct);
        if (e is null) _db.GoalEntries.Add(new GoalEntry { GoalId = id, PeriodStart = start, Value = value });
        else { e.Value = value; e.UpdatedAt = DateTime.UtcNow; }
        await _db.SaveChangesAsync(ct);
        return true;
    }
}
