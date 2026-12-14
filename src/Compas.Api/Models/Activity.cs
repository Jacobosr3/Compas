namespace Compas.Api.Models;

/// <summary>
/// Entrenamiento que no es de pesas (los de pesas llegan de Hevy): cardio, deportes, fuerza sin pesas, movilidad…
/// Suma sus kcal al objetivo de ese día y la automatización semanal lo tiene en cuenta para las cargas.
/// </summary>
public class TrainingActivity : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    /// <summary>Día del entrenamiento (solo la fecha).</summary>
    public DateTime Date { get; set; }
    /// <summary>Nombre del deporte o actividad (Correr, Pádel, Calistenia…).</summary>
    public string Name { get; set; } = "";
    /// <summary>cardio, team, racket, bodyweight, combat, outdoor, mobility u other.</summary>
    public string Category { get; set; } = "other";
    public int DurationMinutes { get; set; }
    /// <summary>light, moderate o vigorous.</summary>
    public string Intensity { get; set; } = "moderate";
    /// <summary>Zona trabajada: legs, upper, full o core (opcional; sirve para ajustar las cargas de la semana).</summary>
    public string? BodyFocus { get; set; }
    public double? DistanceKm { get; set; }
    /// <summary>kcal gastadas por encima del reposo: estimadas (MET) o las que indique el usuario (reloj).</summary>
    public double Calories { get; set; }
    public bool CaloriesManual { get; set; }
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>
/// Pasos de un día, enviados por el atajo de Salud del iPhone. Los que pasan de la base diaria suman su NEAT
/// (actividad que no es ejercicio) al objetivo de calorías de ese día.
/// </summary>
public class DailySteps : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public DateTime Date { get; set; }
    public int Steps { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
