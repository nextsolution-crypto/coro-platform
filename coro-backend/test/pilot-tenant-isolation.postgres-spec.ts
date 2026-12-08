import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { randomUUID } from 'crypto';

/**
 * Pilote GardaWorld (déc. 2026) — balayage d'isolement sur TOUTES les routes HTTP.
 *
 * Les routes sont recensées à l'exécution dans le routeur Express de l'application
 * réelle (aucune liste maintenue à la main) : chaque nouvelle route est couverte
 * d'office. Chaque paramètre d'URL reçoit l'identifiant d'un objet appartenant à
 * une autre organisation (ou, pour le portail client, à un autre client de la même
 * organisation), puis on vérifie deux choses :
 *   1. FUITE : la réponse ne contient jamais le marqueur secret des données visées ;
 *   2. MUTATION : les données visées sont identiques avant et après la requête.
 * Les réponses 2xx sans fuite (ex. liste vide) et les 5xx sont listées pour revue,
 * sans faire échouer le test.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('TEST_DATABASE_URL jetable est obligatoire');

const jwtSecret = 'pilot-tenant-isolation-qa-secret-2026-minimum-32-characters';
process.env.DATABASE_URL = databaseUrl;
process.env.JWT_SECRET = jwtSecret;
process.env.PLATFORM_MFA_SECRET =
  'pilot-tenant-isolation-mfa-secret-2026-minimum-32-characters';
// Aucun appel externe réel pendant le balayage.
delete process.env.ANTHROPIC_API_KEY;
delete process.env.BREVO_API_KEY;

jest.mock('puppeteer', () => ({
  __esModule: true,
  default: { launch: jest.fn() },
}));

jest.setTimeout(20 * 60 * 1000);

type Victim = {
  label: string;
  marker: string;
  org: string;
  client: string;
  building: string;
  project: string;
  document: string;
  version: string;
  user?: string;
};

type Finding = { method: string; path: string; victim: string; status: number };

const ID_BY_PARAM: Record<string, keyof Victim> = {
  projectid: 'project',
  project: 'project',
  clientid: 'client',
  buildingid: 'building',
  documentid: 'document',
  versionid: 'version',
  userid: 'user',
  organizationid: 'org',
  orgid: 'org',
};

const ID_BY_SEGMENT: Record<string, keyof Victim> = {
  projects: 'project',
  project: 'project',
  approval: 'project',
  configurator: 'project',
  generator: 'project',
  export: 'project',
  pca: 'project',
  clients: 'client',
  client: 'client',
  buildings: 'building',
  building: 'building',
  documents: 'document',
  versions: 'version',
  users: 'user',
  organizations: 'org',
};

/** Remplace chaque paramètre par l'identifiant correspondant de la victime. */
export function fillPath(path: string, victim: Victim): string {
  const segments = path.split('/');
  return segments
    .map((segment, index) => {
      if (!segment.startsWith(':')) return segment;
      const name = segment.slice(1).replace(/[?]$/, '').toLowerCase();
      const previous = (segments[index - 1] ?? '').toLowerCase();
      const key =
        ID_BY_PARAM[name] ??
        (name === 'id' ? ID_BY_SEGMENT[previous] : undefined) ??
        'project';
      return encodeURIComponent(String(victim[key] ?? victim.project));
    })
    .join('/');
}

const bigintSafe = (_key: string, value: unknown) =>
  typeof value === 'bigint' ? value.toString() : value;

describe('Pilote — isolement inter-organisations et inter-clients (toutes les routes)', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomUUID();
  const id = (name: string) => `pti-${name}-${suffix}`;
  const ids = {
    orgA: id('org-a'),
    orgB: id('org-b'),
    adminA: id('admin-a'),
    adminB: id('admin-b'),
    operatorB: id('operator-b'),
    clientA1: id('client-a1'),
    clientA2: id('client-a2'),
    clientB: id('client-b'),
    buildingA1: id('building-a1'),
    buildingA2: id('building-a2'),
    buildingB: id('building-b'),
    projectA1: id('project-a1'),
    projectA2: id('project-a2'),
    projectB: id('project-b'),
    documentA2: id('document-a2'),
    documentB: id('document-b'),
    versionA2: id('version-a2'),
    versionB: id('version-b'),
    clientUserA1: id('client-user-a1'),
    clientUserA2: id('client-user-a2'),
  };
  const victimB: Victim = {
    label: 'autre organisation',
    marker: `SECRETORGB${suffix.replace(/-/g, '')}`,
    org: ids.orgB,
    client: ids.clientB,
    building: ids.buildingB,
    project: ids.projectB,
    document: ids.documentB,
    version: ids.versionB,
    user: ids.operatorB,
  };
  const victimA2: Victim = {
    label: 'autre client de la même organisation',
    marker: `SECRETCLIENTA2${suffix.replace(/-/g, '')}`,
    org: ids.orgA,
    client: ids.clientA2,
    building: ids.buildingA2,
    project: ids.projectA2,
    document: ids.documentA2,
    version: ids.versionA2,
  };

  let app: INestApplication | undefined;
  let http: ReturnType<typeof request>;
  const jwt = new JwtService({ secret: jwtSecret });
  const advisorToken = (userId: string, role: string, organizationId: string) =>
    jwt.sign({
      sub: userId,
      email: `${userId}@example.invalid`,
      role,
      organizationId,
      authVersion: 1,
    });
  const clientToken = (clientUserId: string, organizationId: string) =>
    jwt.sign({
      type: 'CLIENT',
      sub: clientUserId,
      organizationId,
      sessionVersion: 0,
    });
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function snapshot(victim: Victim): Promise<string> {
    const state = await Promise.all([
      prisma.project.findUnique({ where: { id: victim.project } }),
      prisma.document.findMany({
        where: { projectId: victim.project },
        orderBy: { id: 'asc' },
      }),
      prisma.projectVersion.findMany({
        where: { projectId: victim.project },
        orderBy: { id: 'asc' },
      }),
      prisma.client.findUnique({ where: { id: victim.client } }),
      prisma.building.findUnique({ where: { id: victim.building } }),
      prisma.project.count({ where: { clientId: victim.client } }),
      prisma.building.count({ where: { clientId: victim.client } }),
      victim.user
        ? prisma.user.findUnique({ where: { id: victim.user } })
        : Promise.resolve(null),
    ]);
    return JSON.stringify(state, bigintSafe);
  }

  function listRoutes(): Array<{ method: string; path: string }> {
    const instance: any = app!.getHttpAdapter().getInstance();
    const stack: any[] = instance.router?.stack ?? instance._router?.stack ?? [];
    const routes: Array<{ method: string; path: string }> = [];
    for (const layer of stack) {
      const route = layer?.route;
      if (!route || typeof route.path !== 'string') continue;
      for (const [method, enabled] of Object.entries(route.methods ?? {})) {
        if (!enabled || !['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
        routes.push({ method: method.toLowerCase(), path: route.path });
      }
    }
    return routes;
  }

  async function sweep(
    routes: Array<{ method: string; path: string }>,
    token: string,
    victims: Victim[],
  ) {
    const leaks: Finding[] = [];
    const mutations: Finding[] = [];
    const accepted: Finding[] = [];
    const errors: Finding[] = [];
    const statuses: Record<string, number> = {};
    const baselines = new Map<string, string>();
    for (const victim of victims) baselines.set(victim.label, await snapshot(victim));

    for (const route of routes) {
      for (const victim of victims) {
        const path = fillPath(route.path, victim);
        let status = 0;
        let body = '';
        try {
          let call = (http as any)[route.method](path)
            .set(auth(token))
            .timeout({ response: 20000, deadline: 30000 });
          if (['post', 'put', 'patch'].includes(route.method)) call = call.send({});
          const response = await call;
          status = response.status;
          body = response.text ?? '';
        } catch (error: any) {
          status = error?.status ?? 599;
          body = String(error?.response?.text ?? '');
        }
        statuses[String(status)] = (statuses[String(status)] ?? 0) + 1;
        const finding = { method: route.method.toUpperCase(), path: route.path, victim: victim.label, status };
        if (body.includes(victim.marker)) leaks.push(finding);
        if (status >= 200 && status < 300 && !body.includes(victim.marker)) accepted.push(finding);
        if (status >= 500) errors.push(finding);
        const after = await snapshot(victim);
        if (after !== baselines.get(victim.label)) {
          mutations.push(finding);
          baselines.set(victim.label, after);
        }
      }
    }
    return { leaks, mutations, accepted, errors, statuses };
  }

  beforeAll(async () => {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { AppModule } = require('../src/app.module');
    const { EmailService } = require('../src/client-portal/email.service');
    const { ExportService } = require('../src/export/export.service');
    const { StorageService } = require('../src/storage/storage.service');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailService)
      .useValue({ send: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(ExportService)
      .useValue({
        generatePdf: jest.fn().mockResolvedValue({ fr: null, en: null }),
        generateLatestApprovedPdf: jest.fn().mockResolvedValue({ fr: null, en: null }),
        generateApprovedSnapshotPdf: jest
          .fn()
          .mockResolvedValue({ fr: Buffer.from('%PDF-1.4 synthetic QA') }),
      })
      .overrideProvider(StorageService)
      .useValue({
        uploadFile: jest.fn(),
        getFile: jest.fn(),
        uploadPrivateImmutable: jest.fn().mockResolvedValue(undefined),
        downloadPrivate: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 synthetic QA')),
      })
      // Le balayage envoie bien plus de 120 requêtes par minute.
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: jest.fn().mockResolvedValue({
          totalHits: 1,
          timeToExpire: 0,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .compile();
    app = moduleRef.createNestApplication();
    // Même validation globale qu'en production (main.ts).
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: false, transform: true }),
    );
    app.setGlobalPrefix('api');
    await app.init();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    http = request(app.getHttpServer());
    await prisma.$connect();

    await prisma.organization.createMany({
      data: [
        { id: ids.orgA, name: 'PTI Organisation A' },
        { id: ids.orgB, name: `PTI Organisation B ${victimB.marker}` },
      ],
    });
    await prisma.user.createMany({
      data: [
        [ids.adminA, 'ADMIN', ids.orgA, 'Admin A'],
        [ids.adminB, 'ADMIN', ids.orgB, 'Admin B'],
        [ids.operatorB, 'OPERATOR', ids.orgB, victimB.marker],
      ].map(([userId, role, organizationId, lastName]) => ({
        id: userId,
        email: `${userId}@example.invalid`,
        password: 'unused-pti-fixture',
        firstName: 'PTI',
        lastName,
        role: role as any,
        organizationId,
        authVersion: 1,
      })),
    });
    await prisma.client.createMany({
      data: [
        [ids.clientA1, ids.orgA, 'PTI Client A1'],
        [ids.clientA2, ids.orgA, `PTI Client ${victimA2.marker}`],
        [ids.clientB, ids.orgB, `PTI Client ${victimB.marker}`],
      ].map(([clientId, organizationId, name]) => ({
        id: clientId,
        organizationId,
        name,
        regulatoryRequirements: [],
      })),
    });
    await prisma.building.createMany({
      data: [
        [ids.buildingA1, ids.orgA, ids.clientA1, 'PTI Bâtiment A1'],
        [ids.buildingA2, ids.orgA, ids.clientA2, `PTI Bâtiment ${victimA2.marker}`],
        [ids.buildingB, ids.orgB, ids.clientB, `PTI Bâtiment ${victimB.marker}`],
      ].map(([buildingId, organizationId, clientId, name]) => ({
        id: buildingId,
        organizationId,
        clientId,
        name,
        address: '1 rue Synthétique',
        city: 'Montréal',
        province: 'QC',
      })),
    });
    const project = (
      projectId: string,
      organizationId: string,
      clientId: string,
      buildingId: string,
      userId: string,
      marker: string,
    ) => ({
      id: projectId,
      name: `PTI PMU ${marker}`,
      documentType: 'PMU' as const,
      year: 2026,
      status: 'VALIDATED' as const,
      approvedAt: new Date(),
      configData: { note: marker },
      organizationId,
      clientId,
      buildingId,
      userId,
    });
    await prisma.project.createMany({
      data: [
        project(ids.projectA1, ids.orgA, ids.clientA1, ids.buildingA1, ids.adminA, 'PTI-A1'),
        project(ids.projectA2, ids.orgA, ids.clientA2, ids.buildingA2, ids.adminA, victimA2.marker),
        project(ids.projectB, ids.orgB, ids.clientB, ids.buildingB, ids.operatorB, victimB.marker),
      ],
    });
    for (const victim of [victimA2, victimB]) {
      await prisma.document.create({
        data: {
          id: victim.document,
          title: `PTI ${victim.marker}`,
          content: { modules: [], note: victim.marker },
          projectId: victim.project,
        },
      });
      await prisma.projectVersion.create({
        data: {
          id: victim.version,
          projectId: victim.project,
          versionNumber: 1,
          label: `PTI ${victim.marker}`,
          snapshot: { name: victim.marker },
        },
      });
    }
    await prisma.clientUser.createMany({
      data: [
        [ids.clientUserA1, ids.clientA1, 'PTI A1'],
        [ids.clientUserA2, ids.clientA2, victimA2.marker],
      ].map(([clientUserId, clientId, lastName]) => ({
        id: clientUserId,
        email: `${clientUserId}@example.invalid`,
        password: 'unused-pti-fixture',
        firstName: 'PTI',
        lastName,
        role: 'CLIENT_CORPORATE' as const,
        buildingIds: [],
        clientId,
        organizationId: ids.orgA,
      })),
    });
  }, 120000);

  afterAll(async () => {
    // Base jetable : nettoyage au mieux, sans faire échouer la suite.
    const orgs = [ids.orgA, ids.orgB];
    const steps: Array<() => Promise<unknown>> = [
      () => prisma.projectVersion.deleteMany({ where: { project: { organizationId: { in: orgs } } } }),
      () => prisma.document.deleteMany({ where: { project: { organizationId: { in: orgs } } } }),
      () => prisma.auditLog.deleteMany({ where: { organizationId: { in: orgs } } }),
      () => prisma.project.deleteMany({ where: { organizationId: { in: orgs } } }),
      () => prisma.clientUser.deleteMany({ where: { organizationId: { in: orgs } } }),
      () => prisma.building.deleteMany({ where: { organizationId: { in: orgs } } }),
      () => prisma.client.deleteMany({ where: { organizationId: { in: orgs } } }),
      () => prisma.user.deleteMany({ where: { organizationId: { in: orgs } } }),
      () => prisma.organization.deleteMany({ where: { id: { in: orgs } } }),
    ];
    for (const step of steps) await step().catch(() => undefined);
    await prisma.$disconnect();
    if (app) await app.close();
  });

  it('remplit les paramètres avec les identifiants de la victime', () => {
    expect(fillPath('/api/projects/:id/versions/:versionId', victimB)).toBe(
      `/api/projects/${ids.projectB}/versions/${ids.versionB}`,
    );
    expect(fillPath('/api/clients/:id', victimB)).toBe(`/api/clients/${ids.clientB}`);
    expect(fillPath('/api/buildings/:buildingId/plans', victimB)).toBe(
      `/api/buildings/${ids.buildingB}/plans`,
    );
  });

  it('contrôle positif : le propriétaire légitime voit ses marqueurs', async () => {
    const own = await http
      .get(`/api/projects/${ids.projectB}`)
      .set(auth(advisorToken(ids.adminB, 'ADMIN', ids.orgB)));
    expect(own.status).toBe(200);
    expect(own.text).toContain(victimB.marker);

    const token = clientToken(ids.clientUserA2, ids.orgA);
    const candidates = await Promise.all([
      http.get(`/api/client-portal/projects/${ids.projectA2}`).set(auth(token)),
      http.get('/api/client-portal/projects').set(auth(token)),
      http.get('/api/client-portal/dashboard').set(auth(token)),
    ]);
    expect(candidates.some((r) => r.status === 200 && r.text.includes(victimA2.marker))).toBe(
      true,
    );
  });

  it('aucun conseiller ne lit ni ne modifie les données d’une autre organisation', async () => {
    const routes = listRoutes().filter(
      (route) => route.path.includes(':') && !route.path.startsWith('/api/client-portal'),
    );
    expect(routes.length).toBeGreaterThan(300);
    const result = await sweep(routes, advisorToken(ids.adminA, 'ADMIN', ids.orgA), [victimB]);
    console.log(
      'Balayage conseiller',
      JSON.stringify(
        {
          routes: routes.length,
          statuses: result.statuses,
          accepted2xx: result.accepted.map((f) => `${f.method} ${f.path} → ${f.status}`),
          errors5xx: result.errors.map((f) => `${f.method} ${f.path} → ${f.status}`),
        },
        null,
        2,
      ),
    );
    expect(result.leaks).toEqual([]);
    expect(result.mutations).toEqual([]);
  });

  it('aucun client ne lit ni ne modifie les données d’un autre client ou d’une autre organisation', async () => {
    const routes = listRoutes().filter(
      (route) => route.path.includes(':') && route.path.startsWith('/api/client-portal'),
    );
    expect(routes.length).toBeGreaterThan(30);
    const result = await sweep(routes, clientToken(ids.clientUserA1, ids.orgA), [
      victimA2,
      victimB,
    ]);
    console.log(
      'Balayage portail client',
      JSON.stringify(
        {
          routes: routes.length,
          statuses: result.statuses,
          accepted2xx: result.accepted.map(
            (f) => `${f.method} ${f.path} [${f.victim}] → ${f.status}`,
          ),
          errors5xx: result.errors.map((f) => `${f.method} ${f.path} [${f.victim}] → ${f.status}`),
        },
        null,
        2,
      ),
    );
    expect(result.leaks).toEqual([]);
    expect(result.mutations).toEqual([]);
  });
});
