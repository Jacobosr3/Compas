namespace Compas.Api.Models;

/// <summary>
/// Recordatorio de la app Recordatorios del iPhone, copiado por el atajo de sincronización. Solo se muestra (agenda,
/// calendario y plan del día): no ocupa tiempo ni entra en el algoritmo de planificación.
/// </summary>
public class AppleReminder : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    /// <summary>Identificador estable calculado a partir de la fecha de creación, la lista y el título.</summary>
    public string Key { get; set; } = "";
    public string Title { get; set; } = "";
    public string? Notes { get; set; }
    public string? ListName { get; set; }
    /// <summary>Día de vencimiento (hora local), si tiene.</summary>
    public DateTime? DueDate { get; set; }
    /// <summary>Hora de vencimiento "HH:mm"; null si es de todo el día o no tiene fecha.</summary>
    public string? DueTime { get; set; }
    public bool IsCompleted { get; set; }
    public DateTime SyncedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Última sincronización de recordatorios de cada usuario.</summary>
public class ReminderSync : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public DateTime LastSyncAt { get; set; } = DateTime.UtcNow;
    public int Count { get; set; }
}
