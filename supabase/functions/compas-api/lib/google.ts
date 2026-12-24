// Envío de cambios a Google Calendar. Versión provisional: mientras no se porta la conexión con Google (parte 3),
// se comporta como la API .NET cuando no hay ninguna cuenta de Google conectada.
export class GoogleError extends Error {}

type Evt = { Id: number; ExternalId: string | null; ExternalCalendarId: string | null };

export async function pushNewEvent(_uid: number, _evt: Evt, _calendarId: string | null | undefined): Promise<string | null> {
  return null;
}
export async function pushUpdate(_uid: number, _evt: Evt, _changes: unknown): Promise<void> {}
export async function pushMove(_uid: number, _evt: Evt, _calendarId: string): Promise<void> {}
export async function pushDelete(_uid: number, _evt: Evt): Promise<void> {}
export async function trySyncIfStale(_uid: number, _maxAgeMinutes: number): Promise<void> {}
