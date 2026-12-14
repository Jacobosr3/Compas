using Compas.Api.Dtos;
using Compas.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace Compas.Api.Controllers;

/// <summary>Entrenamientos que no son de pesas (cardio, deportes, fuerza sin pesas…).</summary>
[ApiController]
[Route("api/activities")]
public class ActivitiesController : ControllerBase
{
    private readonly ActivityService _activities;
    public ActivitiesController(ActivityService activities) => _activities = activities;

    [HttpGet]
    public async Task<ActionResult<List<TrainingActivityDto>>> List([FromQuery] string? from, [FromQuery] string? to, CancellationToken ct)
    {
        var t = DateTime.Today;
        var f = t.AddDays(-30);
        if (!string.IsNullOrEmpty(from) && !WorkoutService.TryParseDate(from, out f)) return BadRequest("'from' debe ser yyyy-MM-dd.");
        if (!string.IsNullOrEmpty(to) && !WorkoutService.TryParseDate(to, out t)) return BadRequest("'to' debe ser yyyy-MM-dd.");
        if (t < f || (t - f).TotalDays > 366) return BadRequest("Rango no válido (máximo 366 días).");
        return await _activities.ListAsync(f, t, ct);
    }

    /// <summary>Nombres ya usados, para autocompletar.</summary>
    [HttpGet("names")]
    public async Task<ActionResult<object>> Names(CancellationToken ct) =>
        Ok((await _activities.KnownNamesAsync(ct)).Select(x => new { name = x.Name, category = x.Category }));

    /// <summary>Pasos de los últimos días (por defecto 7).</summary>
    [HttpGet("steps")]
    public Task<StepsOverviewDto> Steps([FromQuery] int days = 7, CancellationToken ct = default) => _activities.StepsOverviewAsync(days, ct);

    /// <summary>Apunta a mano los pasos de un día (el atajo los sobrescribe en su siguiente envío).</summary>
    [HttpPut("steps")]
    public async Task<ActionResult<StepsOverviewDto>> SetSteps(StepsInput input, CancellationToken ct)
    {
        var date = DateTime.Today;
        if (!string.IsNullOrEmpty(input.Date) && !WorkoutService.TryParseDate(input.Date, out date)) return BadRequest("'date' debe ser yyyy-MM-dd.");
        try { await _activities.SetStepsAsync(date, input.Steps, ct); }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
        return await _activities.StepsOverviewAsync(7, ct);
    }

    [HttpPost]
    public async Task<ActionResult<TrainingActivityDto>> Create(TrainingActivityInput input, CancellationToken ct)
    {
        try { return await _activities.CreateAsync(input, ct); }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<TrainingActivityDto>> Update(int id, TrainingActivityInput input, CancellationToken ct)
    {
        try { return await _activities.UpdateAsync(id, input, ct) is { } dto ? dto : NotFound(); }
        catch (ArgumentException ex) { return BadRequest(ex.Message); }
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct) =>
        await _activities.DeleteAsync(id, ct) ? NoContent() : NotFound();
}
