// ============================================================
// CORO Ops — déclencheurs des routines (pur)
// Horaire : chaque jour, certains jours de la semaine ou un jour du mois, à
// une heure locale du bâtiment. Événement : un type d'événement CORO
// (signal du panneau, incident déclaré…), éventuellement filtré.
// ============================================================

export type ScheduleConfig = { frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY'; weekdays?: number[]; dayOfMonth?: number; time: string };
export type EventConfig = { eventType: string; incidentType?: string; floor?: string };

/** Fenêtre de rattrapage : un passage manqué de la tâche programmée est repris dans les 10 minutes. */
export const SCHEDULE_WINDOW_MINUTES = 10;

export const EVENT_TYPES: Array<{ type: string; label: string }> = [
  { type: 'panel.test', label: 'Essai du panneau d’alarme' },
  { type: 'panel.reset', label: 'Réinitialisation du panneau d’alarme' },
  { type: 'panel.alert', label: 'Signal d’alerte du panneau (1re étape)' },
  { type: 'panel.alarm', label: 'Signal d’alarme générale du panneau' },
  { type: 'incident.triggered', label: 'Incident déclaré' },
  { type: 'pca.activated', label: 'Activation du PCA' },
];

export class OpsTriggerError extends Error {}

export function normalizeTrigger(kind: unknown, raw: any): { triggerKind: 'MANUAL' | 'SCHEDULE' | 'EVENT'; triggerConfig: ScheduleConfig | EventConfig | null } {
  if (kind === 'SCHEDULE') {
    const frequency = ['DAILY', 'WEEKLY', 'MONTHLY'].includes(raw?.frequency) ? raw.frequency : null;
    if (!frequency) throw new OpsTriggerError('Choisissez la fréquence.');
    const time = String(raw?.time ?? '');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new OpsTriggerError('Heure invalide (format 08:30).');
    const config: ScheduleConfig = { frequency, time };
    if (frequency === 'WEEKLY') {
      const days = Array.from(new Set((Array.isArray(raw?.weekdays) ? raw.weekdays : []).map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6))).sort() as number[];
      if (days.length === 0) throw new OpsTriggerError('Choisissez au moins un jour de la semaine.');
      config.weekdays = days;
    }
    if (frequency === 'MONTHLY') {
      const day = Math.round(Number(raw?.dayOfMonth));
      if (!(day >= 1 && day <= 28)) throw new OpsTriggerError('Le jour du mois va de 1 à 28.');
      config.dayOfMonth = day;
    }
    return { triggerKind: 'SCHEDULE', triggerConfig: config };
  }
  if (kind === 'EVENT') {
    const eventType = String(raw?.eventType ?? '');
    if (!EVENT_TYPES.some((e) => e.type === eventType)) throw new OpsTriggerError('Choisissez l’événement qui lance la routine.');
    const config: EventConfig = { eventType };
    if (eventType === 'incident.triggered' && raw?.incidentType) config.incidentType = String(raw.incidentType).slice(0, 40);
    if (raw?.floor) config.floor = String(raw.floor).trim().slice(0, 20) || undefined;
    return { triggerKind: 'EVENT', triggerConfig: config };
  }
  return { triggerKind: 'MANUAL', triggerConfig: null };
}

function localParts(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    day: Number(get('day')),
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')),
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

/**
 * Clé d'occurrence si la routine est due maintenant (dans la fenêtre de
 * rattrapage après l'heure prévue), sinon null.
 */
export function dueOccurrence(config: ScheduleConfig, now: Date, timeZone = 'America/Toronto'): string | null {
  let local;
  try { local = localParts(now, timeZone); } catch { local = localParts(now, 'America/Toronto'); }
  const [h, m] = config.time.split(':').map(Number);
  const target = h * 60 + m;
  if (local.minutes < target || local.minutes >= target + SCHEDULE_WINDOW_MINUTES) return null;
  if (config.frequency === 'WEEKLY' && !(config.weekdays ?? []).includes(local.weekday)) return null;
  if (config.frequency === 'MONTHLY' && local.day !== config.dayOfMonth) return null;
  return `schedule:${local.date}T${config.time}`;
}

export function eventMatches(config: EventConfig, event: { type: string; floor: string | null; payload: any }): boolean {
  if (config.eventType !== event.type) return false;
  if (config.incidentType && event.payload?.incidentType !== config.incidentType) return false;
  if (config.floor && (event.floor ?? '').trim().toLowerCase() !== config.floor.toLowerCase()) return false;
  return true;
}

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export function describeTrigger(kind: string, config: any): string {
  if (kind === 'SCHEDULE' && config) {
    const at = `à ${String(config.time).replace(':', ' h ')}`;
    if (config.frequency === 'DAILY') return `Chaque jour ${at}`;
    if (config.frequency === 'WEEKLY') return `Chaque ${(config.weekdays ?? []).map((d: number) => DAYS[d]).join(', ')} ${at}`;
    return `Le ${config.dayOfMonth} de chaque mois ${at}`;
  }
  if (kind === 'EVENT' && config) return `À chaque « ${EVENT_TYPES.find((e) => e.type === config.eventType)?.label ?? config.eventType} »${config.floor ? `, étage ${config.floor}` : ''}`;
  if (kind === 'INCIDENT_TYPE') return 'Au déclenchement de l’incident';
  return 'Lancé à la demande';
}
