import {
  PopulationAlertChannel,
  PopulationAlertStatus,
  PopulationAlertType,
  PopulationDeliveryMode,
  PopulationDeliveryStatus,
  PopulationGovernanceMode,
  PopulationPreferredLanguage,
  PopulationProgramStatus,
  PopulationSubscriberStatus,
  PrismaClient,
  RueAssessmentStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../src/prisma/prisma.service';
import { PopulationService } from '../src/population/population.service';
import { PopulationProviderError } from '../src/population/population-delivery.service';

// Test de charge du moteur d'envoi Population sur une vraie base PostgreSQL
// (déc. 2026). Fournisseur simulé (40 ms par appel, 5 % de refus « saturé »
// 429 au premier essai) : on mesure le débit de CORO lui-même — réservation,
// revalidation, écritures — et on vérifie l'ordre « les plus proches
// d'abord » et la reprise des refus. Le débit réel vers les téléphones reste
// fixé par l'opérateur.

const databaseUrl = process.env.TEST_DATABASE_URL;
const describePostgres = databaseUrl ? describe : describe.skip;
const RECIPIENTS = 2_000;
const PROVIDER_LATENCY_MS = 40;

describePostgres('Population — débit du moteur d’envoi (PostgreSQL)', () => {
  jest.setTimeout(240_000);
  const prisma = databaseUrl
    ? new PrismaClient({ datasources: { db: { url: databaseUrl } } })
    : new PrismaClient();
  const suffix = randomUUID();
  const ids = {
    organization: `load-org-${suffix}`,
    client: `load-client-${suffix}`,
    building: `load-building-${suffix}`,
    profile: `load-profile-${suffix}`,
    program: `load-program-${suffix}`,
    alert: `load-alert-${suffix}`,
  };

  // Fournisseur simulé : note l'ordre d'envoi, refuse 5 % des premiers essais (429).
  const sentOrder: string[] = [];
  const refusedOnce = new Set<string>();
  const delivery = {
    sendEmail: jest.fn(async (data: { destination: string }) => {
      await new Promise((resolve) => setTimeout(resolve, PROVIDER_LATENCY_MS));
      const index = Number(data.destination.split('-')[1].split('@')[0]);
      if (index % 20 === 7 && !refusedOnce.has(data.destination)) {
        refusedOnce.add(data.destination);
        throw new PopulationProviderError(
          'BREVO_HTTP_429',
          'Too many requests',
        );
      }
      sentOrder.push(data.destination);
      return {
        provider: 'BREVO' as const,
        providerMessageId: `msg-${data.destination}`,
      };
    }),
    sendSms: jest.fn(),
  };
  const readiness = {
    assertAlertChannelReady: jest.fn(),
    getReadiness: jest.fn(() => ({
      population: { sms: 'READY', email: 'READY' },
    })),
  };
  const population = new PopulationService(
    prisma as unknown as PrismaService,
    {} as never,
    delivery as never,
    {} as never,
    readiness as never,
    {} as never,
    {} as never,
  );

  // Distance au site par destinataire (mètres) : mélangée à l'insertion.
  const distanceOf = (i: number) => ((i * 7919) % RECIPIENTS) * 5;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    await prisma.$connect();
    await prisma.organization.create({
      data: { id: ids.organization, name: 'Test de charge Population' },
    });
    await prisma.client.create({
      data: {
        id: ids.client,
        name: 'Test de charge',
        organizationId: ids.organization,
        regulatoryRequirements: [],
      },
    });
    await prisma.building.create({
      data: {
        id: ids.building,
        name: 'Site de charge',
        address: 'Test only',
        city: 'Test',
        province: 'QC',
        latitude: 45.6,
        longitude: -73.43,
        organizationId: ids.organization,
        clientId: ids.client,
      },
    });
    await prisma.rueFacilityProfile.create({
      data: {
        id: ids.profile,
        buildingId: ids.building,
        assessmentStatus: RueAssessmentStatus.CONFIRMED_SUBJECT,
        populationEnabled: true,
      },
    });
    await prisma.populationProgram.create({
      data: {
        id: ids.program,
        rueFacilityProfileId: ids.profile,
        status: PopulationProgramStatus.ACTIVE,
        deliveryMode: PopulationDeliveryMode.LIVE,
        governanceMode: PopulationGovernanceMode.STANDARD,
        publicSlug: `load-${suffix}`,
        nameFR: 'Test de charge',
        registrationEnabled: true,
        smsEnabled: false,
        emailEnabled: true,
      },
    });
    await prisma.populationSubscriber.createMany({
      data: Array.from({ length: RECIPIENTS }, (_, i) => ({
        id: `load-sub-${suffix}-${i}`,
        programId: ids.program,
        status: PopulationSubscriberStatus.ACTIVE,
        email: `citizen-${i}@example.invalid`,
        emailEnabled: true,
        smsEnabled: false,
      })),
    });
    await prisma.populationAlert.create({
      data: {
        id: ids.alert,
        programId: ids.program,
        type: PopulationAlertType.TEST,
        status: PopulationAlertStatus.SENDING,
        sendingAt: new Date(),
        titleFR: 'TEST CORO',
        messageFR: 'TEST CORO',
        createdByType: 'SYSTEM',
        createdById: 'load-test',
        approvedByType: 'SYSTEM',
        approvedById: 'load-test',
        approvedAt: new Date(),
        recipientsFrozenAt: new Date(),
        deliveryModeSnapshot: PopulationDeliveryMode.LIVE,
      },
    });
    await prisma.populationAlertDelivery.createMany({
      data: Array.from({ length: RECIPIENTS }, (_, i) => ({
        idempotencyKey: `${ids.alert}:${i}:EMAIL`,
        alertId: ids.alert,
        subscriberId: `load-sub-${suffix}-${i}`,
        channel: PopulationAlertChannel.EMAIL,
        status: PopulationDeliveryStatus.QUEUED,
        language: PopulationPreferredLanguage.FR,
        messageSnapshot: 'TEST CORO',
        destinationSnapshot: `citizen-${i}@example.invalid`,
        providerIdempotencyKey: randomUUID(),
        priorityDistanceM: distanceOf(i),
      })),
    });
  });

  afterAll(async () => {
    await prisma.populationDeliveryProviderEvent.deleteMany({
      where: { delivery: { alertId: ids.alert } },
    });
    await prisma.populationAlertDelivery.deleteMany({
      where: { alertId: ids.alert },
    });
    await prisma.populationAlert.deleteMany({ where: { id: ids.alert } });
    await prisma.populationSubscriber.deleteMany({
      where: { programId: ids.program },
    });
    await prisma.populationProgram.deleteMany({ where: { id: ids.program } });
    await prisma.rueFacilityProfile.deleteMany({ where: { id: ids.profile } });
    await prisma.building.deleteMany({ where: { id: ids.building } });
    await prisma.client.deleteMany({ where: { id: ids.client } });
    await prisma.organization.deleteMany({ where: { id: ids.organization } });
    await prisma.$disconnect();
  });

  it('envoie vite, les plus proches d’abord, et reprend les refus 429', async () => {
    const started = Date.now();
    await population.processSendingAlertBatch(
      ids.building,
      ids.alert,
      ids.program,
      500,
      { timeBudgetMs: 180_000 },
    );
    const firstPassMs = Date.now() - started;
    const firstPassSent = sentOrder.length;
    const rate = firstPassSent / (firstPassMs / 1000);
    // eslint-disable-next-line no-console
    console.log(
      `[charge Population] ${firstPassSent} envois en ${(firstPassMs / 1000).toFixed(1)} s = ${rate.toFixed(0)}/s ` +
        `(fournisseur simulé ${PROVIDER_LATENCY_MS} ms, ${refusedOnce.size} refus 429 à reprendre)`,
    );

    // Les refus 429 sont en file, pas en échec.
    const afterFirst = await prisma.populationAlertDelivery.groupBy({
      by: ['status'],
      where: { alertId: ids.alert },
      _count: { _all: true },
    });
    const count = (status: string) =>
      afterFirst.find((g) => g.status === status)?._count._all ?? 0;
    // (Une partie des refus peut déjà avoir été reprise pendant le passage.)
    expect(refusedOnce.size).toBeGreaterThan(0);
    expect(count('FAILED')).toBe(0);
    expect(count('SENT') + count('QUEUED')).toBe(RECIPIENTS);

    // Les plus proches d'abord : la distance moyenne des 200 premiers envois
    // est bien plus petite que celle des 200 derniers.
    const distanceByEmail = (email: string) =>
      distanceOf(Number(email.split('-')[1].split('@')[0]));
    const mean = (list: string[]) =>
      list.reduce((n, e) => n + distanceByEmail(e), 0) / list.length;
    expect(mean(sentOrder.slice(0, 200))).toBeLessThan(
      mean(sentOrder.slice(-200)) / 3,
    );

    // Reprise des refus : premier nouvel essai prévu ~2 s plus tard.
    await new Promise((resolve) => setTimeout(resolve, 3_200));
    await population.processSendingAlertBatch(
      ids.building,
      ids.alert,
      ids.program,
      500,
      { timeBudgetMs: 30_000 },
    );
    const final = await prisma.populationAlertDelivery.count({
      where: { alertId: ids.alert, status: 'SENT' },
    });
    expect(final).toBe(RECIPIENTS);

    // Débit minimal attendu de CORO (le fournisseur simulé n'est pas le frein).
    expect(rate).toBeGreaterThan(40);
  });
});
