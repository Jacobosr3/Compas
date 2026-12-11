namespace Compas.Api.Dtos;

/// <summary>Hábito con sus contadores de la semana pedida (fecha yyyy-MM-dd → contador) y su racha actual.</summary>
public record HabitDto(
    int Id, string Name, string Emoji, string Color, string Kind, string? Category,
    int Target, string? Unit, int Step, string TimeOfDay, int DaysMask, int SortOrder, string StartDate,
    int Streak, Dictionary<string, int> Counts, Dictionary<string, string> Notes, List<string> Reminders);

public record HabitInput(
    string Name, string? Emoji, string? Color, string? Kind, string? Category,
    int Target, string? Unit, int? Step, string? TimeOfDay, int? DaysMask, string? StartDate, List<string>? Reminders = null);

/// <summary>Resumen de un día de la semana: hábitos que tocaban y cuántos se cumplieron.</summary>
public record HabitDayDto(string Date, int Total, int Done);

public record HabitWeekDto(string Start, string Today, List<HabitDayDto> Days, List<HabitDto> Habits);

/// <summary>Contador (y nota) de un día. Lo que venga a null no se toca.</summary>
public record HabitLogInput(string Date, int? Count, string? Note);

public record HabitStatDay(string Date, int Count, bool Scheduled, bool Done);

public record HabitStatsDto(int CurrentStreak, int BestStreak, int DaysDone, int DaysScheduled30, int DaysDone30, List<HabitStatDay> Last35);
