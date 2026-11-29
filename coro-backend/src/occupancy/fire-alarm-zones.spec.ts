import { computeAlertFloors, floorReportingMode, isInAlertZone } from './fire-alarm-zones';

const base = { stages: 'TWO_STAGE', floors: ['SS1', 'RC', '2', '3', '4', '5', '6', '7'] };

describe('Alarme à double étape — zones', () => {
  it('origine ±1 : alerte au 5e → 4e, 5e et 6e', () => {
    expect(computeAlertFloors({ ...base, alertZoneRule: 'ORIGIN_ADJACENT' }, '5')).toEqual(['4', '5', '6']);
  });
  it('ne dépasse pas le bas ni le haut du bâtiment', () => {
    expect(computeAlertFloors({ ...base, alertZoneRule: 'ORIGIN_ADJACENT' }, 'SS1')).toEqual(['SS1', 'RC']);
    expect(computeAlertFloors({ ...base, alertZoneRule: 'ORIGIN_ADJACENT' }, '7')).toEqual(['6', '7']);
  });
  it('origine seule, tout le bâtiment, zones sur mesure', () => {
    expect(computeAlertFloors({ ...base, alertZoneRule: 'ORIGIN_ONLY' }, '5')).toEqual(['5']);
    expect(computeAlertFloors({ ...base, alertZoneRule: 'WHOLE_BUILDING' }, '5')).toEqual(base.floors);
    expect(computeAlertFloors({ ...base, alertZoneRule: 'CUSTOM', customZones: { '5': ['5', '6', '7'] } }, '5')).toEqual(['5', '6', '7']);
  });
  it('par prudence, tout le bâtiment sans origine ou sans zone sur mesure définie', () => {
    expect(computeAlertFloors({ ...base, alertZoneRule: 'ORIGIN_ADJACENT' }, null)).toEqual(base.floors);
    expect(computeAlertFloors({ ...base, alertZoneRule: 'CUSTOM', customZones: {} }, '3')).toEqual(base.floors);
  });
  it('un occupant sans étage connu est avisé', () => {
    expect(isInAlertZone('5', ['4', '5', '6'])).toBe(true);
    expect(isInAlertZone('2', ['4', '5', '6'])).toBe(false);
    expect(isInAlertZone(null, ['4', '5', '6'])).toBe(true);
  });
  it('mode de dénombrement par étage (étage entier par défaut)', () => {
    const config = { ...base, alertZoneRule: 'ORIGIN_ADJACENT', floorReporting: { '5': 'TENANT' } };
    expect(floorReportingMode(config, '5')).toBe('TENANT');
    expect(floorReportingMode(config, '4')).toBe('FLOOR');
  });
});
