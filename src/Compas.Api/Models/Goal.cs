namespace Compas.Api.Models;

/// <summary>
/// Objetivo semanal, mensual o anual. Puede ir asociado a un hábito (se cumple si ese hábito se cumple al menos
/// el <see cref="ThresholdPct"/> % de los días del periodo) o ir por su cuenta, con una meta numérica que se apunta a mano.
/// </summary>
public class Goal : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Title { get; set; } = "";
    public string Emoji { get; set; } = "🎯";
    /// <summary>week | month | year</summary>
    public string Period { get; set; } = "week";
    /// <summary>Si se repite en cada periodo desde <see cref="StartPeriod"/>; si no, solo vale para ese periodo.</summary>
    public bool Recurring { get; set; }
    /// <summary>Inicio del primer periodo (lunes, día 1 o 1 de enero).</summary>
    public DateTime StartPeriod { get; set; }
    public int? HabitId { get; set; }
    /// <summary>Con hábito: % de días del periodo en que hay que cumplirlo.</summary>
    public int ThresholdPct { get; set; } = 80;
    /// <summary>Sin hábito: meta (1 = simplemente hecho / no hecho).</summary>
    public int Target { get; set; } = 1;
    public string? Unit { get; set; }
    public int SortOrder { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Progreso apuntado a mano de un objetivo sin hábito, en un periodo concreto.</summary>
public class GoalEntry : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public int GoalId { get; set; }
    public DateTime PeriodStart { get; set; }
    public int Value { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
