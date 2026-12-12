import { describeTrigger, dueOccurrence, eventMatches, normalizeTrigger } from './ops-triggers';

describe('CORO Ops — déclencheurs', () => {
  it('valide les horaires et événements', () => {
    expect(normalizeTrigger('SCHEDULE', { frequency: 'WEEKLY', weekdays: [1, 1, 9], time: '08:30' })).toEqual({ triggerKind: 'SCHEDULE', triggerConfig: { frequency: 'WEEKLY', weekdays: [1], time: '08:30' } });
    expect(() => normalizeTrigger('SCHEDULE', { frequency: 'WEEKLY', weekdays: [], time: '08:30' })).toThrow(/jour/);
    expect(() => normalizeTrigger('SCHEDULE', { frequency: 'DAILY', time: '25:00' })).toThrow(/Heure/);
    expect(() => normalizeTrigger('SCHEDULE', { frequency: 'MONTHLY', dayOfMonth: 31, time: '08:00' })).toThrow(/28/);
    expect(() => normalizeTrigger('EVENT', { eventType: 'device.unknown' })).toThrow(/événement/);
    expect(normalizeTrigger('EVENT', { eventType: 'panel.test', floor: ' 3 ' }).triggerConfig).toEqual({ eventType: 'panel.test', floor: '3' });
    expect(normalizeTrigger('X', {})).toEqual({ triggerKind: 'MANUAL', triggerConfig: null });
  });

  it('calcule l’occurrence due à l’heure locale du bâtiment, une clé par jour', () => {
    const weekly = { frequency: 'WEEKLY' as const, weekdays: [1], time: '08:30' };
    // Lundi 14 déc. 2026, 8 h 34 à Toronto (13 h 34 UTC)
    expect(dueOccurrence(weekly, new Date('2026-12-14T13:34:00Z'))).toBe('schedule:2026-12-14T08:30');
    expect(dueOccurrence(weekly, new Date('2026-12-14T13:29:00Z'))).toBeNull();
    expect(dueOccurrence(weekly, new Date('2026-12-14T13:41:00Z'))).toBeNull();
    expect(dueOccurrence(weekly, new Date('2026-12-15T13:34:00Z'))).toBeNull();
    expect(dueOccurrence({ frequency: 'MONTHLY', dayOfMonth: 14, time: '08:30' }, new Date('2026-12-14T13:30:00Z'))).toBe('schedule:2026-12-14T08:30');
    expect(dueOccurrence({ frequency: 'DAILY', time: '23:55' }, new Date('2026-12-15T04:57:00Z'))).toBe('schedule:2026-12-14T23:55');
  });

  it('filtre les événements', () => {
    expect(eventMatches({ eventType: 'incident.triggered', incidentType: 'MEDICAL' }, { type: 'incident.triggered', floor: null, payload: { incidentType: 'MEDICAL' } })).toBe(true);
    expect(eventMatches({ eventType: 'incident.triggered', incidentType: 'MEDICAL' }, { type: 'incident.triggered', floor: null, payload: { incidentType: 'FIRE_ALARM' } })).toBe(false);
    expect(eventMatches({ eventType: 'panel.test', floor: 'RC' }, { type: 'panel.test', floor: 'rc', payload: {} })).toBe(true);
    expect(describeTrigger('SCHEDULE', { frequency: 'WEEKLY', weekdays: [1, 4], time: '08:30' })).toBe('Chaque lundi, jeudi à 08 h 30');
  });
});
