namespace Compas.Api.Dtos;

public record TrainingActivityDto(
    int Id, string Date, string Name, string Category, int DurationMinutes, string Intensity, string? BodyFocus,
    double? DistanceKm, double Calories, bool CaloriesManual, string? Notes);

/// <summary>Calories null = estimarlas con el MET de la categoría e intensidad y el último peso.</summary>
public record TrainingActivityInput(
    string Date, string Name, string Category, int DurationMinutes, string Intensity, string? BodyFocus = null,
    double? DistanceKm = null, double? Calories = null, string? Notes = null);
