namespace Compas.Api.Services;

/// <summary>
/// Claves VAPID para firmar las notificaciones push (variables de entorno Push__PublicKey, Push__PrivateKey y
/// Push__Subject). Sin ellas las notificaciones quedan desactivadas y la app lo indica.
/// </summary>
public class PushOptions
{
    public string PublicKey { get; set; } = "";
    public string PrivateKey { get; set; } = "";
    /// <summary>Contacto del remitente que exige el estándar: "mailto:…" o una URL https.</summary>
    public string Subject { get; set; } = "";

    public bool Configured => PublicKey.Length > 0 && PrivateKey.Length > 0 && Subject.Length > 0;
}
