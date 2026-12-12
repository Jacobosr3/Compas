using Compas.Api.Models;

namespace Compas.Api.Dtos;

public record MealDto(
    int Id, string Date, string? Time, string? MealType, string? Note, bool HasPhoto, string Status,
    List<MealItem> Items, double TotalCalories, double? ProteinG, double? CarbsG, double? FatG,
    string? AnalysisNotes, DateTime CreatedAt, DateTime? AnalyzedAt, DateTime? ConfirmedAt);

/// <summary>
/// Comida nueva. La foto va en base64 (ya reducida en el navegador; máx. 3 MB) con su tipo MIME (image/jpeg, image/png o image/webp).
/// Hace falta al menos foto o nota.
/// </summary>
/// <summary>Comida nueva. Con <c>Items</c> (calorías y macros puestos a mano) se guarda ya confirmada y Claude no la analiza.</summary>
public record MealCreateInput(string Date, string? Time, string? MealType, string? Note, string? PhotoBase64, string? PhotoContentType, List<MealItemInput>? Items = null);

/// <summary>Alimento propuesto por Claude o corregido por el usuario.</summary>
public record MealItemInput(string Name, string? Quantity, double Calories, double? ProteinG, double? CarbsG, double? FatG);

/// <summary>Propuesta de Claude para una comida pendiente. Nunca la confirma.</summary>
public record MealAnalysisInput(int Id, List<MealItemInput> Items, string? MealType, string? Notes);

/// <summary>Confirmación del usuario; si vienen alimentos, sustituyen a los propuestos.</summary>
public record MealConfirmInput(List<MealItemInput>? Items, string? MealType, string? Date, string? Time, string? Note);

/// <summary>Cambia la descripción (nota) de una comida ya creada. Con <c>Reanalyze</c>, además vuelve a "Pending" para que Claude la estime de nuevo con la nota nueva.</summary>
public record MealNoteInput(string? Note, bool Reanalyze = false);

/// <summary>ActivityCalories: kcal de otros entrenamientos ese día; TargetCalories: objetivo de ese día (base + actividad).</summary>
public record NutritionDayDto(string Date, int Meals, double Calories, double ProteinG, double CarbsG, double FatG,
    double ActivityCalories = 0, double? TargetCalories = null);

/// <summary>Gasto y objetivo calórico estimados con Mifflin-St Jeor; Note explica lo que falta si no se pudo calcular.</summary>
/// <summary>
/// Objetivos diarios estimados. Macros en gramos: proteína 1,8 g/kg (2,2 en definición), grasa 0,9 g/kg (0,8 en definición)
/// e hidratos con las kcal que quedan del objetivo. Null si faltan datos del perfil.
/// </summary>
public record NutritionTargetsDto(
    double? WeightKg, double? Bmr, double? MaintenanceCalories, double? TargetCalories, string Phase, string? Note,
    double? ProteinTargetG = null, double? CarbsTargetG = null, double? FatTargetG = null,
    string MacroSource = "auto", double? AutoProteinTargetG = null, double? AutoCarbsTargetG = null, double? AutoFatTargetG = null,
    // Otros entrenamientos del día (cardio, deportes…): sus kcal se suman al objetivo y van a hidratos.
    string? Date = null, double ActivityCalories = 0, List<string>? Activities = null, double? BaseTargetCalories = null);

/// <summary>Gramos objetivo de macros fijados a mano (pasan a modo manual hasta que se restablezcan).</summary>
public record MacroTargetsInput(double ProteinG, double CarbsG, double FatG);

public record NutritionSummaryDto(
    string From, string To, List<NutritionDayDto> Days, double AverageCalories, int PendingMeals, int ProposedMeals,
    NutritionTargetsDto Targets, double? AverageTargetCalories = null);
