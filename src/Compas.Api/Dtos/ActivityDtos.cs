namespace Compas.Api.Dtos;

public record TrainingActivityDto(
    int Id, string Date, string Name, string Category, int DurationMinutes, string Intensity, string? BodyFocus,
    double? DistanceKm, double Calories, bool CaloriesManual, string? Notes);

/// <summary>Calories null = estimarlas con el MET de la categoría e intensidad y el último peso.</summary>
public record TrainingActivityInput(
    string Date, string Name, string Category, int DurationMinutes, string Intensity, string? BodyFocus = null,
    double? DistanceKm = null, double? Calories = null, string? Notes = null);

/// <summary>Pasos de un día (null si no llegaron) y las kcal de NEAT que suman.</summary>
public record StepsDayDto(string Date, int? Steps, double Calories);

/// <summary>Pasos de los últimos días, la base que ya cubre el perfil y la última vez que llegó un dato.</summary>
public record StepsOverviewDto(int Baseline, DateTime? LastSyncAt, List<StepsDayDto> Days);

public record StepsInput(string? Date, int Steps);
