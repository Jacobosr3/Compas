using Compas.Api.Dtos;
using Compas.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace Compas.Api.Controllers;

/// <summary>Objetivos semanales, mensuales y anuales.</summary>
[ApiController]
[Route("api/goals")]
public class GoalsController : ControllerBase
{
    private readonly GoalService _goals;
    public GoalsController(GoalService goals) => _goals = goals;

    /// <summary>Objetivos del periodo (week | month | year) que contiene <paramref name="date"/>; por defecto, el actual.</summary>
    [HttpGet]
    public async Task<ActionResult<GoalPeriodDto>> Get([FromQuery] string? period, [FromQuery] string? date, CancellationToken ct)
    {
        var d = DateTime.Today;
        if (!string.IsNullOrEmpty(date) && !WorkoutService.TryParseDate(date, out d)) return BadRequest("'date' debe ser yyyy-MM-dd.");
        return await _goals.PeriodAsync(period ?? "week", d, ct);
    }

    [HttpPost]
    public async Task<ActionResult<object>> Create(GoalInput input, CancellationToken ct)
    {
        try { return Ok(new { id = await _goals.CreateAsync(input, ct) }); }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
    }

    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, GoalInput input, CancellationToken ct)
    {
        try { return await _goals.UpdateAsync(id, input, ct) ? NoContent() : NotFound(); }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct) =>
        await _goals.DeleteAsync(id, ct) ? NoContent() : NotFound();

    [HttpPut("{id:int}/value")]
    public async Task<IActionResult> SetValue(int id, GoalValueInput input, CancellationToken ct)
    {
        try { return await _goals.SetValueAsync(id, input, ct) ? NoContent() : NotFound(); }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
    }
}
