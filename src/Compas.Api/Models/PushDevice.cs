namespace Compas.Api.Models;

/// <summary>
/// Un dispositivo (navegador o app instalada) suscrito a las notificaciones push del usuario. Los datos vienen de
/// <c>PushManager.subscribe</c> en el navegador: la URL del servicio de push y las dos claves para cifrar el mensaje.
/// </summary>
public class PushDevice : IUserOwned
{
    public int Id { get; set; }
    public int UserId { get; set; }

    /// <summary>URL del servicio de push del navegador (Apple, Google, Mozilla…); única por dispositivo.</summary>
    public string Endpoint { get; set; } = "";
    public string P256dh { get; set; } = "";
    public string Auth { get; set; } = "";

    /// <summary>Para reconocer el dispositivo en la lista (p. ej. "iPhone · Safari").</summary>
    public string? Label { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? LastSentAt { get; set; }
}
