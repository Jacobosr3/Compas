namespace Compas.Api.Dtos;

/// <summary>Recordatorio de Apple. <c>DueDate</c> yyyy-MM-dd y <c>DueTime</c> HH:mm (hora local).</summary>
public record AppleReminderDto(int Id, string Title, string? Notes, string? ListName, string? DueDate, string? DueTime, bool IsCompleted);

/// <summary>Todos los recordatorios copiados y cuándo fue la última sincronización (null si nunca).</summary>
public record AppleRemindersDto(string? LastSyncAt, List<AppleReminderDto> Items);

/// <summary>Un recordatorio tal como lo manda el atajo.</summary>
public record ReminderSyncItem(string Title, string? Due, string? List, bool Completed, string? Created, string? Notes);
