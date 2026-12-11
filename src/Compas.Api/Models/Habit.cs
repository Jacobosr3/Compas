namespace Compas.Api.Models;

/// <summary>
/// Hábito que se quiere construir (beber agua, leer…) o dejar (snus, picar…).
/// Cada día lleva un contador: para construir, se cumple al llegar al objetivo; para dejar, si no se pasa del límite.
/// </summary>
public class Habit : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Name { get; set; } = "";
    /// <summary>Emoji que lo identifica.</summary>
    public string Emoji { get; set; } = "✅";
    /// <summary>Color de la tarjeta (#rrggbb).</summary>
    public string Color { get; set; } = "#2f3a4a";
    /// <summary>build (construir) o quit (dejar).</summary>
    public string Kind { get; set; } = "build";
    /// <summary>Categoría libre para filtrar (Healthy, Desarrollo…).</summary>
    public string? Category { get; set; }
    /// <summary>Objetivo diario (construir) o máximo permitido (dejar; 0 = nada).</summary>
    public int Target { get; set; } = 1;
    /// <summary>Unidad opcional del contador (ml, páginas, min…).</summary>
    public string? Unit { get; set; }
    /// <summary>Cuánto suma el botón «Agregar» (p. ej. 250 ml).</summary>
    public int Step { get; set; } = 1;
    /// <summary>any, morning, afternoon o night.</summary>
    public string TimeOfDay { get; set; } = "any";
    /// <summary>Días de la semana en que toca, como máscara: bit 0 = lunes … bit 6 = domingo (127 = todos).</summary>
    public int DaysMask { get; set; } = 127;
    public int SortOrder { get; set; }
    public bool IsArchived { get; set; }
    /// <summary>Desde qué día cuenta (para la racha y los días anteriores).</summary>
    public DateTime StartDate { get; set; } = DateTime.Today;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Contador de un hábito en un día, con una nota opcional.</summary>
public class HabitLog : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public int HabitId { get; set; }
    public DateTime Date { get; set; }
    public int Count { get; set; }
    public string? Note { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
