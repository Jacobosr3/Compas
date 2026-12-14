using System.Globalization;
using Compas.Api.Data;
using Compas.Api.Dtos;
using Compas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Compas.Api.Services;

/// <summary>Entrenamientos que no son de pesas: alta, lista y kcal por día para el objetivo de comidas.</summary>
public class ActivityService
{
    private readonly CompasDbContext _db;
    public ActivityService(CompasDbContext db) => _db = db;

    public static readonly string[] Categories = ["cardio", "team", "racket", "bodyweight", "combat", "outdoor", "mobility", "other"];
    public static readonly string[] Intensities = ["light", "moderate", "vigorous"];
    public static readonly string[] Focuses = ["legs", "upper", "full", "core"];

    /// <summary>MET aproximados (Compendium of Physical Activities) por categoría e intensidad: suave, moderada, intensa.</summary>
    private static (double Light, double Moderate, double Vigorous) Met(string category) => category switch
    {
        "cardio" => (5, 8, 11),
        "team" => (5, 7, 9),
        "racket" => (4.5, 6, 7.5),
        "bodyweight" => (3.5, 5, 8),
        "combat" => (6, 8, 10.5),
        "outdoor" => (4, 6, 8),
        "mobility" => (2.5, 3, 4),
        _ => (3.5, 5, 7),
    };

    /// <summary>
    /// kcal netas = (MET − 1) × kg × horas: se resta el reposo, que ya va en el mantenimiento. Sin peso registrado se usan 70 kg.
    /// </summary>
    internal static double Estimate(string category, string intensity, int minutes, double? weightKg)
    {
        var (l, m, v) = Met(category);
        var met = intensity switch { "light" => l, "vigorous" => v, _ => m };
        return Math.Round((met - 1) * (weightKg ?? 70) * minutes / 60.0);
    }

    private static string D(DateTime d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static TrainingActivityDto ToDto(TrainingActivity a) =>
        new(a.Id, D(a.Date), a.Name, a.Category, a.DurationMinutes, a.Intensity, a.BodyFocus, a.DistanceKm, a.Calories, a.CaloriesManual, a.Notes);

    public async Task<List<TrainingActivityDto>> ListAsync(DateTime from, DateTime to, CancellationToken ct) =>
        (await _db.TrainingActivities.AsNoTracking().Where(a => a.Date >= from && a.Date <= to)
            .OrderByDescending(a => a.Date).ThenByDescending(a => a.Id).ToListAsync(ct)).Select(ToDto).ToList();

    /// <summary>Nombres usados antes (para autocompletar), el más reciente primero, con su última categoría.</summary>
    public async Task<List<(string Name, string Category)>> KnownNamesAsync(CancellationToken ct) =>
        (await _db.TrainingActivities.AsNoTracking().OrderByDescending(a => a.Date).ThenByDescending(a => a.Id)
            .Select(a => new { a.Name, a.Category }).Take(300).ToListAsync(ct))
        .DistinctBy(a => a.Name.ToLowerInvariant()).Select(a => (a.Name, a.Category)).ToList();

    /// <summary>Pasos que ya cubre el nivel de actividad del perfil: solo cuentan los que pasan de aquí.</summary>
    public const int StepsBaseline = 5000;

    /// <summary>kcal de NEAT por los pasos que superan la base: unos 0,0005 kcal por paso y kg (≈ 0,04 kcal/paso con 80 kg).</summary>
    internal static double StepsKcal(int steps, double? weightKg) =>
        Math.Round(Math.Max(0, steps - StepsBaseline) * (weightKg ?? 70) * 0.0005);

    private static string Thousands(int n) => n.ToString("#,0", CultureInfo.InvariantCulture).Replace(',', '.');

    private async Task<double?> WeightAsync(CancellationToken ct) =>
        await _db.BodyMeasurements.AsNoTracking().Where(m => m.WeightKg != null)
            .OrderByDescending(m => m.Date).Select(m => m.WeightKg).FirstOrDefaultAsync(ct);

    /// <summary>kcal de actividad por día entre dos fechas (ambas incluidas): otros entrenamientos más los pasos (NEAT).</summary>
    public async Task<Dictionary<DateTime, (double Calories, List<string> Names)>> CaloriesByDayAsync(DateTime from, DateTime to, CancellationToken ct)
    {
        var result = (await _db.TrainingActivities.AsNoTracking().Where(a => a.Date >= from && a.Date <= to)
                .Select(a => new { a.Date, a.Calories, a.Name }).ToListAsync(ct))
            .GroupBy(a => a.Date.Date).ToDictionary(g => g.Key, g => (g.Sum(x => x.Calories), g.Select(x => x.Name).ToList()));
        var steps = await _db.DailySteps.AsNoTracking().Where(s => s.Date >= from && s.Date <= to).ToListAsync(ct);
        if (steps.Count == 0) return result;
        var weight = await WeightAsync(ct);
        foreach (var s in steps)
        {
            var kcal = StepsKcal(s.Steps, weight);
            if (kcal <= 0) continue;
            var (cal, names) = result.TryGetValue(s.Date.Date, out var cur) ? cur : (0, new List<string>());
            names.Add($"{Thousands(s.Steps)} pasos");
            result[s.Date.Date] = (cal + kcal, names);
        }
        return result;
    }

    /// <summary>Guarda (o reemplaza) los pasos de un día y devuelve el texto para la notificación del atajo.</summary>
    public async Task<string> SetStepsAsync(DateTime date, int steps, CancellationToken ct)
    {
        if (steps < 0 || steps > 200000) throw new ArgumentException("Los pasos deben estar entre 0 y 200.000.");
        if (date.Date > DateTime.Today) throw new ArgumentException("No se pueden apuntar pasos de un día que aún no ha llegado.");
        var row = await _db.DailySteps.FirstOrDefaultAsync(x => x.Date == date.Date, ct);
        if (row is null) { row = new DailySteps { Date = date.Date }; _db.DailySteps.Add(row); }
        row.Steps = steps;
        row.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        var kcal = StepsKcal(steps, await WeightAsync(ct));
        var day = date.Date == DateTime.Today ? "hoy" : date.Date == DateTime.Today.AddDays(-1) ? "ayer" : D(date);
        return kcal > 0
            ? $"👣 {Thousands(steps)} pasos {day}: +{Thousands((int)kcal)} kcal al objetivo de comidas."
            : $"👣 {Thousands(steps)} pasos {day}: aún no pasas de {Thousands(StepsBaseline)}, así que no suma kcal.";
    }

    /// <summary>Pasos de los últimos <paramref name="days"/> días (hoy incluido), con sus kcal y la última sincronización.</summary>
    public async Task<StepsOverviewDto> StepsOverviewAsync(int days, CancellationToken ct)
    {
        days = Math.Clamp(days, 1, 60);
        var today = DateTime.Today;
        var from = today.AddDays(1 - days);
        var rows = await _db.DailySteps.AsNoTracking().Where(x => x.Date >= from && x.Date <= today).ToListAsync(ct);
        var weight = await WeightAsync(ct);
        var byDay = rows.ToDictionary(r => r.Date.Date);
        var list = Enumerable.Range(0, days).Select(i => from.AddDays(i)).Select(d =>
            byDay.TryGetValue(d, out var r) ? new StepsDayDto(D(d), r.Steps, StepsKcal(r.Steps, weight)) : new StepsDayDto(D(d), null, 0)).ToList();
        DateTime? last = rows.Count == 0
            ? await _db.DailySteps.AsNoTracking().OrderByDescending(x => x.UpdatedAt).Select(x => (DateTime?)x.UpdatedAt).FirstOrDefaultAsync(ct)
            : rows.Max(r => r.UpdatedAt);
        return new StepsOverviewDto(StepsBaseline, last is null ? null : DateTime.SpecifyKind(last.Value, DateTimeKind.Utc), list);
    }

    /// <summary>Pasos de un día, si los hay.</summary>
    public async Task<int?> StepsOnAsync(DateTime date, CancellationToken ct) =>
        await _db.DailySteps.AsNoTracking().Where(x => x.Date == date.Date).Select(x => (int?)x.Steps).FirstOrDefaultAsync(ct);

    public async Task<TrainingActivityDto> CreateAsync(TrainingActivityInput input, CancellationToken ct)
    {
        var a = new TrainingActivity();
        await ApplyAsync(a, input, ct);
        _db.TrainingActivities.Add(a);
        await _db.SaveChangesAsync(ct);
        return ToDto(a);
    }

    public async Task<TrainingActivityDto?> UpdateAsync(int id, TrainingActivityInput input, CancellationToken ct)
    {
        var a = await _db.TrainingActivities.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (a is null) return null;
        await ApplyAsync(a, input, ct);
        await _db.SaveChangesAsync(ct);
        return ToDto(a);
    }

    public async Task<bool> DeleteAsync(int id, CancellationToken ct)
    {
        var a = await _db.TrainingActivities.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (a is null) return false;
        _db.TrainingActivities.Remove(a);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    private async Task ApplyAsync(TrainingActivity a, TrainingActivityInput input, CancellationToken ct)
    {
        if (!WorkoutService.TryParseDate(input.Date, out var date)) throw new ArgumentException("'date' debe ser yyyy-MM-dd.");
        if (date > DateTime.Today.AddDays(1)) throw new ArgumentException("No se pueden apuntar entrenamientos de días futuros.");
        var name = (input.Name ?? "").Trim();
        if (name.Length == 0) throw new ArgumentException("Pon el nombre del deporte o actividad.");
        if (name.Length > 80) throw new ArgumentException("El nombre es demasiado largo (máx. 80).");
        if (!Categories.Contains(input.Category)) throw new ArgumentException("Categoría no válida.");
        if (!Intensities.Contains(input.Intensity)) throw new ArgumentException("Intensidad no válida.");
        if (input.BodyFocus is { Length: > 0 } f && !Focuses.Contains(f)) throw new ArgumentException("Zona trabajada no válida.");
        if (input.DurationMinutes is < 5 or > 600) throw new ArgumentException("La duración tiene que estar entre 5 y 600 minutos.");
        if (input.DistanceKm is { } km && (double.IsNaN(km) || km < 0 || km > 500)) throw new ArgumentException("Distancia no válida.");
        if (input.Calories is { } kc && (double.IsNaN(kc) || kc < 0 || kc > 5000)) throw new ArgumentException("Las kcal tienen que estar entre 0 y 5000.");

        a.Date = date.Date;
        a.Name = name;
        a.Category = input.Category;
        a.DurationMinutes = input.DurationMinutes;
        a.Intensity = input.Intensity;
        a.BodyFocus = string.IsNullOrWhiteSpace(input.BodyFocus) ? null : input.BodyFocus;
        a.DistanceKm = input.DistanceKm;
        a.Notes = string.IsNullOrWhiteSpace(input.Notes) ? null : input.Notes.Trim()[..Math.Min(500, input.Notes.Trim().Length)];
        if (input.Calories is { } manual)
        {
            a.Calories = Math.Round(manual);
            a.CaloriesManual = true;
        }
        else
        {
            var weight = await _db.BodyMeasurements.AsNoTracking().Where(m => m.WeightKg != null && m.Date <= date)
                .OrderByDescending(m => m.Date).Select(m => m.WeightKg).FirstOrDefaultAsync(ct)
                ?? await _db.BodyMeasurements.AsNoTracking().Where(m => m.WeightKg != null)
                    .OrderBy(m => m.Date).Select(m => m.WeightKg).FirstOrDefaultAsync(ct);
            a.Calories = Estimate(a.Category, a.Intensity, a.DurationMinutes, weight);
            a.CaloriesManual = false;
        }
    }
}
