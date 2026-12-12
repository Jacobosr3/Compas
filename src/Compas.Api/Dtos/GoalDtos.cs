namespace Compas.Api.Dtos;

/// <summary>
/// Objetivo en un periodo. Con hábito: <c>Value</c> = días cumplidos, <c>Target</c> = días necesarios,
/// <c>Planned</c> = días que tocaba el hábito en el periodo. Sin hábito: lo apuntado y la meta.
/// </summary>
public record GoalDto(
    int Id, string Title, string Emoji, string Period, bool Recurring, string StartPeriod,
    int? HabitId, string? HabitName, string? HabitEmoji, string? HabitColor, int ThresholdPct,
    int Target, string? Unit, int Value, int Planned, bool Done, bool Failed);

public record GoalPeriodDto(string Period, string Start, string End, string Today, List<GoalDto> Goals);

public record GoalInput(string Title, string? Emoji, string? Period, bool Recurring, string? StartDate, int? HabitId, int? ThresholdPct, int? Target, string? Unit);

public record GoalValueInput(string Date, int Value);
