import { computeSetup, SetupSnapshot } from './population-setup';

const approvedDoc = { visibility: 'shared', status: 'valide', lifecycleState: 'APPROVED', revokedAt: null, expiresAt: null, supersededEffectiveAt: null };
const fullDispersion = {
  dispersionModelName: 'DNV Phast', dispersionStudyTitle: 'Étude', dispersionStudyReference: 'Pinchin', dispersionStudyDate: new Date('2025-07-24'),
  toxicEndpointName: 'AEGL-2', toxicEndpointConcentrationPpm: 160, toxicEndpointAveragingTimeSeconds: 600, windSpeedMetersPerSecond: 1.5,
  atmosphericStabilityClass: 'F', releaseDurationSeconds: 600, receptorHeightMeters: 1.7, dispersionAssumptions: 'H', dispersionLimitations: 'L',
};
const zone = (over: Record<string, unknown> = {}) => ({
  code: 'Z1', nameFR: 'Zone', purpose: 'SHELTER_IN_PLACE', maxDistanceKm: 4.85, geometry: null, protectiveAction: 'SHELTER_IN_PLACE',
  instructionFR: 'Restez à l’intérieur', validatedAt: new Date(), approvedForAlerting: true, ...over,
});
const scenario = (over: Record<string, unknown> = {}) => ({
  id: 'sc', nameFR: 'Rejet HPR', validatedAt: new Date(), defaultProtectiveAction: 'SHELTER_IN_PLACE', publicInstructionFR: 'Restez à l’intérieur',
  dispersionReviewedAt: new Date(), dispersionSourceFile: approvedDoc, ...fullDispersion, impactZones: [zone()],
  alertTitleFR: 'Alerte', alertMessageFR: 'Fuite', allClearTitleFR: 'Fin', allClearMessageFR: 'Terminé', messagesApprovedAt: new Date(), ...over,
});
const base = (over: Partial<SetupSnapshot> = {}): SetupSnapshot => ({
  hasGps: true,
  profile: { assessmentStatus: 'CONFIRMED_SUBJECT', substances: [{ validatedAt: new Date() }], scenarios: [scenario() as any], sensitiveAssets: [], authorities: 1 },
  program: {
    status: 'ACTIVE', deliveryMode: 'SANDBOX', nameFR: 'Alerte voisins', smsEnabled: true, emailEnabled: true,
    privacyTextFR: 'p', consentTextFR: 'c', consentVersion: 'v1', registrationEnabled: true,
  },
  activeSubscribers: 3,
  testAlertsSent: 1,
  ...over,
});

describe('mise en service Sentinelle Population', () => {
  it('tout en place en mode test : « Prêt — en mode test », jamais « prêt à alerter »', () => {
    const s = computeSetup(base());
    expect(s.state).toBe('READY_TEST');
    expect(s.done).toBe(s.total);
    expect(computeSetup(base({ program: { ...base().program!, deliveryMode: 'LIVE' } })).state).toBe('READY_LIVE');
  });

  it('rien de fait : commencer par les données du site', () => {
    const s = computeSetup(base({ profile: null, program: null, activeSubscribers: 0, testAlertsSent: 0 }));
    expect(s.state).toBe('NOT_STARTED');
    expect(s.nextStepKey).toBe('SITE_DATA');
    expect(s.steps.map((x) => x.key)).toEqual(['SITE_DATA', 'DISPERSION', 'ALERT_ZONE', 'VALIDATION', 'ZONE_APPROVAL', 'MESSAGES', 'PROGRAM', 'SUBSCRIBERS', 'TEST']);
  });

  it('une zone « impact modélisé » ne compte pas comme zone d’alerte, et le dit', () => {
    const s = computeSetup(base({ profile: { ...base().profile!, scenarios: [scenario({ impactZones: [zone({ purpose: 'MODELED_IMPACT', approvedForAlerting: false })] }) as any] } }));
    const step = s.steps.find((x) => x.key === 'ALERT_ZONE')!;
    expect(step.status).toBe('TODO');
    expect(step.todo[0]).toMatch(/impact modélisé/);
    expect(s.steps.find((x) => x.key === 'ZONE_APPROVAL')!.status).toBe('BLOCKED');
    expect(s.state).toBe('IN_PROGRESS');
  });

  it('document source non approuvé : renvoie au dossier du bâtiment', () => {
    const s = computeSetup(base({ profile: { ...base().profile!, scenarios: [scenario({ dispersionSourceFile: { ...approvedDoc, lifecycleState: 'DRAFT', status: 'en_revision' }, impactZones: [zone({ approvedForAlerting: false })] }) as any] } }));
    const step = s.steps.find((x) => x.key === 'DISPERSION')!;
    expect(step.status).toBe('TODO');
    expect(step.action).toBe('DOCUMENTS');
    expect(step.todo.join(' ')).toMatch(/approuver le document source/);
  });

  it('étude incomplète : liste en clair ce qui manque', () => {
    const s = computeSetup(base({ profile: { ...base().profile!, scenarios: [scenario({ windSpeedMetersPerSecond: null, dispersionLimitations: '', dispersionReviewedAt: null }) as any] } }));
    expect(s.steps.find((x) => x.key === 'DISPERSION')!.todo[0]).toMatch(/vitesse du vent, limites/);
  });

  it('les étapes recommandées ne bloquent pas le « prêt »', () => {
    expect(computeSetup(base({ activeSubscribers: 0, testAlertsSent: 0 })).state).toBe('READY_TEST');
  });

  it('programme suspendu : l’indique en premier', () => {
    expect(computeSetup(base({ program: { ...base().program!, status: 'SUSPENDED' } })).state).toBe('SUSPENDED');
  });
});

describe('scénario guidé', () => {
  it('préfère le scénario à l’étude complète (rapport réel) au scénario fictif sans étude', () => {
    const empty = Object.fromEntries(Object.keys(fullDispersion).map((k) => [k, null]));
    const fictif = scenario({ id: 'demo', nameFR: 'Démo', dispersionReviewedAt: null, dispersionSourceFile: null,
      ...empty, impactZones: [zone({ approvedForAlerting: false })] });
    const reel = scenario({ id: 'reel', nameFR: 'Scénario 3', validatedAt: null, dispersionReviewedAt: null,
      impactZones: [zone({ purpose: 'MODELED_IMPACT', approvedForAlerting: false })] });
    const s = computeSetup(base({ profile: { ...base().profile!, scenarios: [fictif as any, reel as any] } }));
    expect(s.steps.find((x) => x.key === 'DISPERSION')!.scenarioId).toBe('reel');
  });

  it('autorité locale exigée, comme sur la page Données RUE', () => {
    const s = computeSetup(base({ profile: { ...base().profile!, authorities: 0 } }));
    expect(s.steps[0].todo.join(' ')).toMatch(/autorité locale/);
    expect(s.state).toBe('IN_PROGRESS');
  });
});

describe('messages prêts à envoyer', () => {
  it('messages absents : étape à faire, rien n’est « prêt »', () => {
    const s = computeSetup(base({ profile: { ...base().profile!, scenarios: [scenario({ alertMessageFR: null, messagesApprovedAt: null }) as any] } }));
    const step = s.steps.find((x) => x.key === 'MESSAGES')!;
    expect(step.status).toBe('TODO');
    expect(step.todo[0]).toContain('message d’alerte');
    expect(s.state).toBe('IN_PROGRESS');
  });

  it('messages rédigés mais non approuvés : demande l’approbation', () => {
    const s = computeSetup(base({ profile: { ...base().profile!, scenarios: [scenario({ messagesApprovedAt: null }) as any] } }));
    expect(s.steps.find((x) => x.key === 'MESSAGES')!.todo[0]).toContain('approuver');
  });
});
