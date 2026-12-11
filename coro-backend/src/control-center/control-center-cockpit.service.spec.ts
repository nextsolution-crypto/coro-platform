import {
  ControlCenterCockpitService,
  jobStatus,
  monthlyEquivalentMinor,
  sortTodos,
} from './control-center-cockpit.service';
import {
  localParts,
  renderDigestHtml,
  toE164,
} from './control-center-watch.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';

const now = new Date('2026-12-01T12:00:00Z');
const started = new Date('2026-11-01T00:00:00Z');

describe('centre de contrôle — calculs', () => {
  it('ramène chaque montant à un équivalent mensuel', () => {
    expect(monthlyEquivalentMinor(120000n, 'YEAR', 'ANNUAL')).toBe(10000);
    expect(monthlyEquivalentMinor(9900n, 'MONTH', 'ANNUAL')).toBe(9900);
    expect(monthlyEquivalentMinor(30000n, null, 'QUARTERLY')).toBe(10000);
    expect(monthlyEquivalentMinor(null, 'MONTH', 'MONTHLY')).toBe(0);
  });

  it('classe les tâches automatiques : à l’heure, en retard, en échec, en attente', () => {
    const job = { expectedEveryMinutes: 60 };
    expect(
      jobStatus(
        job,
        {
          lastSucceededAt: new Date(now.getTime() - 10 * 60_000),
          lastFailedAt: null,
        },
        now,
        started,
      ),
    ).toBe('OK');
    expect(
      jobStatus(
        job,
        {
          lastSucceededAt: new Date(now.getTime() - 3 * 3_600_000),
          lastFailedAt: null,
        },
        now,
        started,
      ),
    ).toBe('LATE');
    expect(
      jobStatus(
        job,
        {
          lastSucceededAt: new Date(now.getTime() - 3_600_000),
          lastFailedAt: new Date(now.getTime() - 60_000),
        },
        now,
        started,
      ),
    ).toBe('FAILING');
    expect(
      jobStatus(job, undefined, now, new Date(now.getTime() - 5 * 60_000)),
    ).toBe('WAITING');
    expect(jobStatus(job, undefined, now, started)).toBe('LATE');
  });

  it('trie la liste « À faire » par urgence', () => {
    const sorted = sortTodos([
      { key: 'a', severity: 'LOW', category: 'SUPPORT', title: 'a' },
      { key: 'b', severity: 'CRITICAL', category: 'ALERTES', title: 'b' },
      { key: 'c', severity: 'MEDIUM', category: 'ARGENT', title: 'c' },
    ]);
    expect(sorted.map((t) => t.key)).toEqual(['b', 'c', 'a']);
  });

  const baseInput = () => ({
    alerts: {
      deliveries: {
        sent30d: 0,
        failed30d: 0,
        successRate30d: null,
        realIncidentFailed24h: 0,
        exerciseFailed24h: 0,
        populationFailed24h: 0,
        stuck: 0,
        series30d: [],
      },
      invitations: { failed30d: 0, stuck: 0 },
      approvalNotificationsFailed30d: 0,
      displays: { active: 0, offline: 0, offlineList: [] },
      kiosks: { active: 0, offline: 0, offlineList: [] },
      jobs: [] as any[],
    },
    money: {
      siteCompliance: [] as any[],
      mrrMinor: 0,
      arrMinor: 0,
      activeSubscriptions: 0,
      pastDueSubscriptions: 0,
      invoices: {
        toIssueCount: 0,
        toIssueMinor: 0,
        overdueCount: 0,
        overdueMinor: 0,
        outstandingMinor: 0,
      },
      renewals90d: [],
      pipeline: {
        openProposals: 0,
        firstYearMinor: 0,
        annualMinor: 0,
        expiringSoon: [],
        proposals: [],
        prospectsActive: 0,
        conversions90d: 0,
      },
      series12m: [],
    },
    clients: {
      activeAdvisors7d: 0,
      activeAdvisors30d: 0,
      activeClientUsers30d: 0,
      documentViews30d: 0,
      byStatus: {},
      organizations: [] as any[],
      series90d: [],
    },
    support: {
      open: 0,
      overdueFirstResponse: 0,
      waitingOnUs24h: 0,
      newFeedback: 0,
      series30d: [],
    },
    platform: {
      release: {
        commit: null,
        shortCommit: null,
        builtAt: null,
        processStartedAt: started.toISOString(),
        uptimeSeconds: 1,
        node: 'v22',
        memoryRssBytes: 1,
      },
      database: { available: false, reason: 'x', measuredAt: '' },
      storage: { available: false, reason: 'x', measuredAt: '' },
      backups: { available: false, reason: 'x', measuredAt: '' },
      brevo: { available: false, reason: 'x', measuredAt: '' },
      ai: {
        calls30d: 0,
        coroCalls30d: 0,
        webCalls30d: 0,
        tokens30d: 0,
        failures30d: 0,
        series30d: [],
      },
    },
    security: {
      mfaPolicy: '',
      loginFailed24h: 0,
      platformLoginFailed24h: 0,
      clientLoginFailed24h: 0,
      mfaFailed24h: 0,
      peakFailuresPerHour48h: 0,
      trustedDevicesNew7d: 0,
      superAdmins: [],
      recentAdminActions: [],
      series48h: [],
    },
  });

  it('signale le certificat CORO AI à 60 jours puis en critique à 14 jours', () => {
    const service = new ControlCenterCockpitService({} as any, {} as any);
    const at = (daysLeft: number) => {
      const input: any = baseInput();
      input.platform.certificates = [
        {
          key: 'coro-ai-server',
          label: 'Certificat du serveur CORO AI',
          available: true,
          subject: 'coro-production',
          issuer: 'CORO AI Production CA',
          notAfter: new Date(Date.now() + daysLeft * 86_400_000).toISOString(),
          daysLeft,
        },
      ];
      return service
        .buildTodos(input)
        .filter((t) => t.key === 'platform.certificate.coro-ai-server');
    };
    expect(at(90)).toHaveLength(0);
    expect(at(60)).toEqual([expect.objectContaining({ severity: 'HIGH' })]);
    expect(at(14)).toEqual([expect.objectContaining({ severity: 'CRITICAL' })]);
    expect(at(-1)[0].title).toContain('expiré');
  });

  it('ne signale rien quand tout va bien', () => {
    const service = new ControlCenterCockpitService({} as any, {} as any);
    expect(service.buildTodos(baseInput() as any)).toEqual([]);
  });

  it('met en tête une alerte d’incident réel non livrée et ignore les organisations internes', () => {
    const service = new ControlCenterCockpitService({} as any, {} as any);
    const input: any = baseInput();
    input.alerts.deliveries.realIncidentFailed24h = 2;
    input.support.newFeedback = 1;
    input.clients.organizations = [
      {
        id: 'i',
        name: 'Interne',
        status: 'DÉCROCHE',
        relationship: 'INTERNAL',
        idleDays: 40,
      },
      {
        id: 'c',
        name: 'Client',
        status: 'DÉCROCHE',
        relationship: 'DIRECT',
        idleDays: 40,
      },
    ];
    input.platform.brevo = {
      available: true,
      measuredAt: '',
      smsCredits: 30,
      emailCredits: 100,
      plan: 'free',
    };
    input.money.siteCompliance = [
      { organizationId: 'g', organization: 'Firme', reference: 'C-1', contractedSites: 200, activeBuildings: 212, overage: 12 },
      { organizationId: 'h', organization: 'Autre', reference: 'C-2', contractedSites: 50, activeBuildings: 40, overage: 0 },
    ];
    const todos = service.buildTodos(input);
    expect(todos[0]).toEqual(
      expect.objectContaining({
        severity: 'CRITICAL',
        key: 'alerts.real-failed',
      }),
    );
    expect(todos.map((t) => t.key)).toContain('platform.sms-credits');
    expect(todos.map((t) => t.key)).toContain('clients.idle.c');
    expect(todos.find((t) => t.key === 'money.sites.g')?.title).toContain('12 bâtiment(s) au-delà du contrat');
    expect(todos.map((t) => t.key)).not.toContain('money.sites.h');
    expect(todos.map((t) => t.key)).not.toContain('clients.idle.i');
    expect(todos[todos.length - 1].severity).toBe('LOW');
  });
});

describe('centre de contrôle — veille', () => {
  it('donne la date et l’heure de Montréal', () => {
    expect(localParts(new Date('2026-12-01T12:30:00Z'))).toEqual({
      date: '2026-12-01',
      hour: 7,
    });
    expect(localParts(new Date('2026-12-02T03:00:00Z'))).toEqual({
      date: '2026-12-01',
      hour: 22,
    });
  });

  it('normalise les numéros nord-américains', () => {
    expect(toE164('514-555-0199')).toBe('+15145550199');
    expect(toE164('1 (514) 555-0199')).toBe('+15145550199');
    expect(toE164('+33 6 12 34 56 78')).toBe('+33612345678');
    expect(toE164('123')).toBeNull();
    expect(toE164(null)).toBeNull();
  });

  it('échappe le contenu du résumé quotidien', () => {
    const service = new ControlCenterCockpitService({} as any, {} as any);
    const input: any = {
      todos: [
        {
          key: 'x',
          severity: 'HIGH',
          category: 'CLIENTS',
          title: '<script>alert(1)</script>',
        },
      ],
      alerts: {
        deliveries: { successRate30d: null, realIncidentFailed24h: 0 },
        kiosks: { offline: 0 },
        displays: { offline: 0 },
        jobs: [],
      },
      money: {
        mrrMinor: 0,
        arrMinor: 0,
        invoices: { overdueCount: 0, overdueMinor: 0 },
        pipeline: { openProposals: 0, firstYearMinor: 0 },
      },
      clients: {
        activeAdvisors7d: 0,
        activeAdvisors30d: 0,
        documentViews30d: 0,
        byStatus: {},
      },
      platform: {
        release: { shortCommit: null },
        storage: { available: false },
        brevo: { available: false },
        ai: { calls30d: 0 },
      },
      security: { loginFailed24h: 0, trustedDevicesNew7d: 0 },
      support: { open: 0 },
    };
    void service;
    const html = renderDigestHtml(input, 'mardi 1 décembre 2026');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Ouvrir le centre de contrôle');
  });
});

describe('suivi de la plateforme', () => {
  it('reste sans effet hors application (aucune base attachée)', async () => {
    PlatformMonitor.detach();
    expect(() => PlatformMonitor.count('x')).not.toThrow();
    await expect(PlatformMonitor.track('job', async () => 42)).resolves.toBe(
      42,
    );
    await expect(
      PlatformMonitor.track('job', async () =>
        Promise.reject(new Error('boom')),
      ),
    ).rejects.toThrow('boom');
  });

  it('note un échec sans masquer l’erreur de la tâche', async () => {
    const upsert = jest.fn().mockResolvedValue({});
    PlatformMonitor.attach({
      platformJobHeartbeat: { upsert },
      $executeRaw: jest.fn().mockResolvedValue(1),
    } as any);
    await expect(
      PlatformMonitor.track('k', async () =>
        Promise.reject(new Error('panne')),
      ),
    ).rejects.toThrow('panne');
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { jobKey: 'k' } }),
    );
    await expect(PlatformMonitor.track('k', async () => 'ok')).resolves.toBe(
      'ok',
    );
    expect(upsert).toHaveBeenCalledTimes(2);
    // Deuxième réussite dans la même minute : pas de nouvelle écriture.
    await PlatformMonitor.track('k', async () => 'ok');
    expect(upsert).toHaveBeenCalledTimes(2);
    PlatformMonitor.detach();
  });
});
