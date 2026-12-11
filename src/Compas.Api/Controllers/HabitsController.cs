using Compas.Api.Dtos;
using Compas.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace Compas.Api.Controllers;

/// <summary>Hábitos para construir o dejar, con su contador por día.</summary>
[ApiController]
[Route("api/habits")]
public class HabitsController : ControllerBase
{
    private readonly HabitService _habits;
    public HabitsController(HabitService habits) => _habits = habits;

    /// <summary>La semana (de lunes a domingo) que contiene <paramref name="date"/>; por defecto, la actual.</summary>
    [HttpGet("week")]
    public async Task<ActionResult<HabitWeekDto>> Week([FromQuery] string? date, CancellationToken ct)
    {
        var d = DateTime.Today;
        if (!string.IsNullOrEmpty(date) && !WorkoutService.TryParseDate(date, out d)) return BadRequest("'date' debe ser yyyy-MM-dd.");
        return await _habits.WeekAsync(d, ct);
    }

    [HttpPost]
    public async Task<ActionResult<object>> Create(HabitInput input, CancellationToken ct)
    {
        try { return Ok(new { id = await _habits.CreateAsync(input, ct) }); }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
    }

    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, HabitInput input, CancellationToken ct)
    {
        try { return await _habits.UpdateAsync(id, input, ct) ? NoContent() : NotFound(); }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct) =>
        await _habits.DeleteAsync(id, ct) ? NoContent() : NotFound();

    [HttpPut("order")]
    public async Task<IActionResult> Reorder(List<int> ids, CancellationToken ct)
    {
        await _habits.ReorderAsync(ids, ct);
        return NoContent();
    }

    [HttpPut("{id:int}/log")]
    public async Task<IActionResult> Log(int id, HabitLogInput input, CancellationToken ct)
    {
        try { return await _habits.LogAsync(id, input, ct) ? NoContent() : NotFound(); }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
    }

    [HttpGet("{id:int}/stats")]
    public async Task<ActionResult<HabitStatsDto>> Stats(int id, CancellationToken ct) =>
        await _habits.StatsAsync(id, ct) is { } s ? s : NotFound();
}
