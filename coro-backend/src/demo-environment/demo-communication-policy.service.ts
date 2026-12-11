import { controlledOtpAllowed } from '../population/population-controlled-otp';
import { controlledPopulationCampaignPinned } from '../population/population-controlled-live-test.constants';
import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import {
  DemoCommunicationChannel,
  DemoCommunicationMode,
  PopulationAlertType,
  PopulationAlertStatus,
  PopulationAlertChannel,
  PopulationDeliveryMode,
  PopulationDeliveryStatus,
  PopulationGovernanceMode,
  PopulationProgramStatus,
} from '@prisma/client';
import { estimateControlledCampaignCost } from '../population/population-controlled-test-cost';
import { PrismaService } from '../prisma/prisma.service';

export type DemoCommunicationDecision =
  | { disposition: 'LIVE' }
  | { disposition: 'SIMULATED'; eventId: string }
  | { disposition: 'BLOCKED'; eventId: string };

export type DemoCommunicationRequest = {
  organizationId: string;
  channel: DemoCommunicationChannel;
  operation: string;
  recipient?: string;
  payload: unknown;
  idempotencyKey?: string;
  populationOtpProgramId?: string;
  controlledPopulationContext?: {
    programId: string;
    alertId: string;
    deliveryId: string;
  };
};

function digest(value: unknown): string {
  return createHash('sha256')
    .update(typeof value === 'string' ? value : JSON.stringify(value))
    .digest('hex');
}

const AUTHENTICATION_LIVE_OPERATIONS = new Set([
  'PLATFORM_MFA',
  'PLATFORM_PASSWORD_RESET',
  'CLIENT_PASSWORD_RESET',
  'CLIENT_MAGIC_LINK',
  'CLIENT_INVITATION',
  'ORGANIZATION_USER_INVITATION',
  'SENTINELLE_EMPLOYEE_PIN',
  // Circuit documentaire : mêmes destinataires autorisés que l'authentification,
  // pour pouvoir tester de bout en bout avec les comptes de démonstration.
  'DOCUMENT_AVAILABLE',
  'DOCUMENT_REFUSED',
  'DOCUMENT_SIGNED',
  'DOCUMENT_REMINDER',
]);
const CORO_DEMO_ORGANIZATION_ID = '916f54ec-af22-45e0-99db-a369d9630002';

// Envoi réel de toute la démo (10 déc. 2026, décision du fondateur) : quand
// DemoEnvironment.liveCommunications est vrai, tous les courriels et SMS de
// l'organisation de démonstration partent vraiment, quel que soit le module
// (Sentinelle, Incident, Population, documents…). Seuls les destinataires
// réservés à la fiction restent simulés, pour ne jamais écrire à un inconnu
// ni abîmer la réputation du compte d'envoi.
const DEMO_LIVE_CHANNELS = new Set<DemoCommunicationChannel>([
  DemoCommunicationChannel.EMAIL,
  DemoCommunicationChannel.SMS,
]);
const RESERVED_EMAIL_DOMAINS = ['example.com', 'example.net', 'example.org'];
const RESERVED_EMAIL_TLDS = ['invalid', 'test', 'example', 'localhost'];

export function isReservedTestRecipient(
  channel: DemoCommunicationChannel,
  recipient: string | undefined,
): boolean {
  const value = (recipient || '').trim().toLowerCase();
  if (!value) return true;
  if (channel === DemoCommunicationChannel.EMAIL) {
    const domain = value.split('@')[1];
    if (!domain || !domain.includes('.')) return true;
    if (RESERVED_EMAIL_TLDS.includes(domain.split('.').pop()!)) return true;
    return RESERVED_EMAIL_DOMAINS.some(
      (reserved) => domain === reserved || domain.endsWith(`.${reserved}`),
    );
  }
  if (channel === DemoCommunicationChannel.SMS) {
    const normalized = normalizeDemoSmsRecipient(value);
    if (!normalized) return true;
    const area = normalized.slice(2, 5);
    const exchange = normalized.slice(5, 8);
    const line = Number(normalized.slice(8));
    // Plan de numérotation nord-américain : indicatif ou central commençant
    // par 0 ou 1 = invalide ; indicatif 555 et numéros 555-0100 à 555-0199
    // = réservés à la fiction.
    if (/^[01]/.test(area) || /^[01]/.test(exchange)) return true;
    if (area === '555') return true;
    return exchange === '555' && line >= 100 && line <= 199;
  }
  return false;
}

const DEMO_SENTINELLE_EMAIL_RECIPIENT = 'demo-client@getcoro.io';
const DEMO_SENTINELLE_EMAIL_OPERATIONS = new Set([
  'COORDINATOR_ALERT',
  'MEMBER_ALERT',
  'OCCUPANT_ALERT',
  'TASK_ACK_ESCALATION_LEVEL_1',
  'TASK_ACK_ESCALATION_LEVEL_2',
]);

export function isSentinelleDemoEmailCandidate(
  request: Pick<
    DemoCommunicationRequest,
    'organizationId' | 'channel' | 'recipient' | 'operation'
  >,
): boolean {
  return (
    request.organizationId === CORO_DEMO_ORGANIZATION_ID &&
    request.channel === DemoCommunicationChannel.EMAIL &&
    request.recipient?.trim().toLowerCase() ===
      DEMO_SENTINELLE_EMAIL_RECIPIENT &&
    DEMO_SENTINELLE_EMAIL_OPERATIONS.has(request.operation)
  );
}

// Test réel contrôlé des SMS Sentinelle dans la démo (21 nov. 2026) : seul
// un numéro dont l'empreinte SHA-256 (format E.164) figure dans
// DEMO_SENTINELLE_SMS_LIVE_RECIPIENT_SHA256 reçoit de vrais SMS d'incident
// ou de panique. Le numéro lui-même n'est jamais versionné.
const DEMO_SENTINELLE_SMS_OPERATIONS = new Set([
  ...DEMO_SENTINELLE_EMAIL_OPERATIONS,
  'INCIDENT_NOTIFICATION',
]);

export function normalizeDemoSmsRecipient(
  value: string | undefined,
): string | null {
  const digits = (value || '').replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return null;
}

// Test réel de Sentinelle Population dans la démo (10 déc. 2026, décision du
// fondateur) : les codes de vérification et les alertes Population partent
// vraiment, mais seulement vers les destinataires déjà autorisés de la démo
// (empreintes SHA-256 : numéros de DEMO_SENTINELLE_SMS_LIVE_RECIPIENT_SHA256,
// courriels de DEMO_AUTH_EMAIL_LIVE_RECIPIENT_SHA256_ALLOWLIST, ou
// DEMO_POPULATION_LIVE_RECIPIENT_SHA256). Tous les autres restent simulés.
const DEMO_POPULATION_LIVE_OPERATIONS = new Set([
  'POPULATION_SUBSCRIBER_OTP',
  'POPULATION_ACCESS_REQUEST',
  'POPULATION_CONTACT_CHANGE_OTP',
  'POPULATION_ALERT',
]);

function hashList(value: string | undefined): string[] {
  return (value || '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter((v) => /^[a-f0-9]{64}$/.test(v));
}

export function isPopulationDemoLiveCandidate(
  request: Pick<
    DemoCommunicationRequest,
    'organizationId' | 'channel' | 'recipient' | 'operation'
  >,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (request.organizationId !== CORO_DEMO_ORGANIZATION_ID) return false;
  if (!DEMO_POPULATION_LIVE_OPERATIONS.has(request.operation)) return false;
  const extra = hashList(env.DEMO_POPULATION_LIVE_RECIPIENT_SHA256);
  if (request.channel === DemoCommunicationChannel.SMS) {
    const normalized = normalizeDemoSmsRecipient(request.recipient);
    if (!normalized) return false;
    return [
      ...hashList(env.DEMO_SENTINELLE_SMS_LIVE_RECIPIENT_SHA256),
      ...extra,
    ].includes(digest(normalized));
  }
  if (request.channel === DemoCommunicationChannel.EMAIL) {
    const normalized = request.recipient?.trim().toLowerCase();
    if (!normalized) return false;
    return [
      ...hashList(env.DEMO_AUTH_EMAIL_LIVE_RECIPIENT_SHA256_ALLOWLIST),
      ...extra,
    ].includes(digest(normalized));
  }
  return false;
}

/**
 * Exceptions validées par le fondateur (3 déc. 2026) : dans une démo active en mode SIMULATE,
 * ces opérations passent réellement par le fournisseur d'IA pour pouvoir être montrées :
 * - l'analyse des photos de la visite terrain ;
 * - la transcription des notes vocales et le pré-remplissage des rapports d'exercice ;
 * - l'analyse d'un PUE ou d'une étude de dispersion importé dans Sentinelle Population (9 déc. 2026) ;
 * - la transcription des notes vocales du relevé et le pré-remplissage du configurateur
 *   (11 déc. 2026, même nature que la visite terrain et les notes d'exercice).
 * Aucune autre opération IA n'est concernée.
 */
export const DEMO_LIVE_AI_OPERATIONS = [
  'FIELD_VISIT_PHOTO_ANALYSIS',
  'EXERCISE_VOICE_TRANSCRIPTION',
  'EXERCISE_REPORT_PREFILL',
  'ANNUAL_REVIEW_DRAFT',
  'RUE_DOCUMENT_EXTRACTION',
  'FIELD_VISIT_VOICE_TRANSCRIPTION',
  'FIELD_VISIT_CONFIGURATOR_PREFILL',
] as const;

export function isFieldVisitAiDemoCandidate(request: {
  channel: unknown;
  operation: string;
}) {
  return (
    (request.channel as string) === 'AI_PROVIDER' &&
    (DEMO_LIVE_AI_OPERATIONS as readonly string[]).includes(request.operation)
  );
}

export function isSentinelleDemoSmsCandidate(
  request: Pick<
    DemoCommunicationRequest,
    'organizationId' | 'channel' | 'recipient' | 'operation'
  >,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (request.organizationId !== CORO_DEMO_ORGANIZATION_ID) return false;
  if (request.channel !== DemoCommunicationChannel.SMS) return false;
  if (!DEMO_SENTINELLE_SMS_OPERATIONS.has(request.operation)) return false;
  const normalized = normalizeDemoSmsRecipient(request.recipient);
  if (!normalized) return false;
  const allowed = (env.DEMO_SENTINELLE_SMS_LIVE_RECIPIENT_SHA256 || '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter((v) => /^[a-f0-9]{64}$/.test(v));
  return allowed.includes(digest(normalized));
}

@Injectable()
export class DemoCommunicationPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  async organizationIdForRecipient(email: string): Promise<string | null> {
    const normalized = email.trim().toLowerCase();
    const [user, clientUser] = await Promise.all([
      this.prisma.user.findUnique({
        where: { email: normalized },
        select: { organizationId: true },
      }),
      this.prisma.clientUser.findUnique({
        where: { email: normalized },
        select: { organizationId: true },
      }),
    ]);
    const ids = [
      ...new Set(
        [user?.organizationId, clientUser?.organizationId].filter(Boolean),
      ),
    ];
    return ids.length === 1 ? ids[0]! : null;
  }

  async evaluate(
    request: DemoCommunicationRequest,
  ): Promise<DemoCommunicationDecision> {
    const environment = await this.prisma.demoEnvironment.findUnique({
      where: { organizationId: request.organizationId },
      select: {
        status: true,
        communicationMode: true,
        externalProvidersDisabled: true,
        liveCommunications: true,
      },
    });
    if (!environment) {
      if (request.operation === 'POPULATION_CONTROLLED_LIVE_TEST')
        throw new Error('CONTROLLED_POPULATION_ENVIRONMENT_MISSING');
      return { disposition: 'LIVE' };
    }
    if (
      request.operation === 'POPULATION_SUBSCRIBER_OTP' &&
      request.populationOtpProgramId &&
      request.recipient &&
      controlledOtpAllowed(process.env, {
        ...request,
        programId: request.populationOtpProgramId,
        recipient: request.recipient,
      })
    ) {
      return this.claimControlledOtp(request);
    }

    if (!environment.externalProvidersDisabled) {
      throw new Error('DEMO_EXTERNAL_PROVIDER_POLICY_INVALID');
    }

    const foundationBlocked =
      environment.status !== 'ACTIVE' ||
      environment.communicationMode === DemoCommunicationMode.BLOCK;
    const authenticationLiveException =
      !foundationBlocked && (await this.isAuthenticationLiveException(request));
    const controlledPopulationLiveException =
      !foundationBlocked &&
      (await this.isControlledPopulationLiveException(request));
    const sentinelleDemoEmailException =
      !foundationBlocked &&
      environment.communicationMode === DemoCommunicationMode.SIMULATE &&
      (await this.isSentinelleDemoEmailException(request));
    const sentinelleDemoSmsException =
      !foundationBlocked &&
      environment.communicationMode === DemoCommunicationMode.SIMULATE &&
      isSentinelleDemoSmsCandidate(request);
    const populationDemoException =
      !foundationBlocked &&
      environment.communicationMode === DemoCommunicationMode.SIMULATE &&
      isPopulationDemoLiveCandidate(request);
    const fieldVisitAiException =
      !foundationBlocked &&
      (environment.communicationMode as string) === 'SIMULATE' &&
      isFieldVisitAiDemoCandidate(request);
    // Envoi réel de toute la démo : courriels et SMS seulement, jamais le
    // test contrôlé Population (qui garde ses propres verrous), jamais un
    // destinataire réservé à la fiction.
    const demoLiveCommunication =
      !foundationBlocked &&
      environment.liveCommunications === true &&
      DEMO_LIVE_CHANNELS.has(request.channel) &&
      request.operation !== 'POPULATION_CONTROLLED_LIVE_TEST' &&
      !isReservedTestRecipient(request.channel, request.recipient);
    // Keep real-demo evidence separate from a previous simulated attempt.
    const auditKey = demoLiveCommunication
      ? `DEMO_LIVE_V1:${request.idempotencyKey ?? digest({ channel: request.channel, operation: request.operation, recipient: request.recipient, payload: request.payload, at: Date.now() })}`
      : sentinelleDemoEmailException
      ? `SENTINELLE_DEMO_REAL_EMAIL_V1:${request.idempotencyKey}`
      : populationDemoException
        ? `POPULATION_DEMO_REAL_V1:${request.idempotencyKey ?? digest({ channel: request.channel, recipient: request.recipient, payload: request.payload, at: Date.now() })}`
        : sentinelleDemoSmsException
          ? `SENTINELLE_DEMO_REAL_SMS_V1:${request.idempotencyKey ?? digest({ recipient: request.recipient, payload: request.payload, at: Date.now() })}`
          : (request.idempotencyKey ??
            digest({
              channel: request.channel,
              operation: request.operation,
              recipient: request.recipient,
              payload: request.payload,
            }));
    // A rejected real-test request is never converted into a simulated success.
    const blocked =
      foundationBlocked ||
      (request.operation === 'POPULATION_CONTROLLED_LIVE_TEST' &&
        !controlledPopulationLiveException);
    const event = await this.prisma.demoCommunicationEvent.upsert({
      where: {
        organizationId_idempotencyKey: {
          organizationId: request.organizationId,
          idempotencyKey: auditKey,
        },
      },
      create: {
        organizationId: request.organizationId,
        channel: request.channel,
        operation: request.operation,
        recipientHash: request.recipient
          ? digest(request.recipient.trim().toLowerCase())
          : null,
        payloadHash: digest(request.payload),
        idempotencyKey: auditKey,
        simulated:
          !blocked &&
          !demoLiveCommunication &&
          !authenticationLiveException &&
          !controlledPopulationLiveException &&
          !sentinelleDemoEmailException &&
          !sentinelleDemoSmsException &&
          !populationDemoException &&
          !fieldVisitAiException,
        blocked,
      },
      update: {},
      select: { id: true },
    });
    if (blocked) return { disposition: 'BLOCKED', eventId: event.id };
    if (
      demoLiveCommunication ||
      authenticationLiveException ||
      controlledPopulationLiveException ||
      sentinelleDemoEmailException ||
      sentinelleDemoSmsException ||
      populationDemoException ||
      fieldVisitAiException
    )
      return { disposition: 'LIVE' };
    return { disposition: 'SIMULATED', eventId: event.id };
  }

  private async claimControlledOtp(
    request: DemoCommunicationRequest,
  ): Promise<DemoCommunicationDecision> {
    // One irreversible claim per channel/destination/window. An ambiguous provider
    // result consumes the claim: no automatic retry or second transport call.
    const normalizedRecipient =
      request.channel === 'EMAIL'
        ? request.recipient!.trim().toLowerCase()
        : request.recipient!.replace(/[\s().-]/g, '');
    const idempotencyKey = digest([
      'CONTROLLED_POPULATION_OTP',
      request.populationOtpProgramId,
      request.channel,
      digest(normalizedRecipient),
      process.env.POPULATION_CONTROLLED_OTP_EXPIRES_AT,
    ]);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0))`;
      const environment = await tx.demoEnvironment.findUnique({
        where: { organizationId: request.organizationId },
      });
      const program = await tx.populationProgram.findUnique({
        where: { id: request.populationOtpProgramId },
        include: {
          rueFacilityProfile: { include: { building: true } },
          subscribers: {
            where: { isSynthetic: false },
            select: {
              phoneCanonical: true,
              emailCanonical: true,
              status: true,
            },
          },
        },
      });
      const previous = await tx.demoCommunicationEvent.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: request.organizationId,
            idempotencyKey,
          },
        },
      });
      const normalized =
        request.channel === 'EMAIL'
          ? request.recipient!.trim().toLowerCase()
          : request.recipient!.replace(/[\s().-]/g, '');
      const subscriber =
        program?.subscribers.length === 1 ? program.subscribers[0] : null;
      const eligible =
        controlledOtpAllowed(process.env, {
          ...request,
          programId: request.populationOtpProgramId!,
          recipient: request.recipient!,
        }) &&
        environment?.status === 'ACTIVE' &&
        environment.communicationMode === 'SIMULATE' &&
        environment.externalProvidersDisabled &&
        program?.status === 'ACTIVE' &&
        program.registrationEnabled &&
        program.deliveryMode === 'SANDBOX' &&
        program.governanceMode === 'DUAL_CONTROL' &&
        program.rueFacilityProfile.building.organizationId ===
          request.organizationId &&
        subscriber &&
        ['PENDING_VERIFICATION', 'ACTIVE'].includes(subscriber.status) &&
        (request.channel === 'SMS'
          ? program.smsEnabled && subscriber.phoneCanonical === normalized
          : program.emailEnabled && subscriber.emailCanonical === normalized);
      if (previous) return { disposition: 'BLOCKED', eventId: previous.id };
      const event = await tx.demoCommunicationEvent.create({
        data: {
          organizationId: request.organizationId,
          channel: request.channel,
          operation: request.operation,
          recipientHash: digest(normalized),
          // Do not persist a brute-forceable hash of a six-digit OTP.
          payloadHash: digest({
            operation: request.operation,
            programId: request.populationOtpProgramId,
            channel: request.channel,
          }),
          idempotencyKey,
          blocked: !eligible,
          simulated: false,
        },
        select: { id: true },
      });
      return eligible
        ? { disposition: 'LIVE' }
        : { disposition: 'BLOCKED', eventId: event.id };
    });
  }

  private async isControlledPopulationLiveException(
    request: DemoCommunicationRequest,
  ): Promise<boolean> {
    if (
      process.env.POPULATION_CONTROLLED_LIVE_TEST_ENABLED !== 'true' ||
      process.env.POPULATION_CONTROLLED_LIVE_TEST_STOP !== 'false' ||
      request.operation !== 'POPULATION_CONTROLLED_LIVE_TEST' ||
      request.organizationId !==
        process.env.POPULATION_CONTROLLED_LIVE_TEST_ORGANIZATION_ID ||
      !request.recipient ||
      !request.controlledPopulationContext
    ) {
      return false;
    }
    const variable =
      request.channel === DemoCommunicationChannel.EMAIL
        ? 'POPULATION_CONTROLLED_LIVE_TEST_EMAIL_SHA256'
        : request.channel === DemoCommunicationChannel.SMS
          ? 'POPULATION_CONTROLLED_LIVE_TEST_SMS_SHA256'
          : null;
    if (!variable) return false;
    const configured = process.env[variable]?.trim().toLowerCase();
    const normalized =
      request.channel === DemoCommunicationChannel.EMAIL
        ? request.recipient.trim().toLowerCase()
        : request.recipient.replace(/[\s().-]/g, '');
    if (
      !configured ||
      !/^[a-f0-9]{64}$/.test(configured) ||
      configured !== digest(normalized)
    ) {
      return false;
    }

    /*
     * L'appelant ne peut pas transformer le nom d'operation en autorisation.
     * La preuve est reconstruite depuis la livraison canonique au plus pres
     * du transport fournisseur. Elle lie tenant, programme, campagne,
     * destination, canal et cle d'idempotence a un etat encore envoyable.
     */
    const context = request.controlledPopulationContext;
    if (
      !controlledPopulationCampaignPinned(process.env, {
        organizationId: request.organizationId,
        programId: context.programId,
        alertId: context.alertId,
      })
    )
      return false;
    const delivery = await this.prisma.populationAlertDelivery.findUnique({
      where: { id: context.deliveryId },
      select: {
        alertId: true,
        idempotencyKey: true,
        providerIdempotencyKey: true,
        channel: true,
        status: true,
        suppressionReason: true,
        destinationSnapshot: true,
        alert: {
          select: {
            id: true,
            programId: true,
            type: true,
            status: true,
            titleFR: true,
            titleEN: true,
            deliveryModeSnapshot: true,
            createdByType: true,
            createdById: true,
            approvedByType: true,
            approvedById: true,
            program: {
              select: {
                id: true,
                status: true,
                governanceMode: true,
                rueFacilityProfile: {
                  select: {
                    building: { select: { organizationId: true } },
                  },
                },
              },
            },
            deliveries: {
              select: {
                channel: true,
                subscriberId: true,
                destinationSnapshot: true,
                messageSnapshot: true,
              },
            },
          },
        },
      },
    });
    if (!delivery) return false;

    const program = delivery.alert.program;
    const destination = delivery.destinationSnapshot
      ? request.channel === DemoCommunicationChannel.EMAIL
        ? delivery.destinationSnapshot.trim().toLowerCase()
        : delivery.destinationSnapshot.replace(/[\s().-]/g, '')
      : null;
    const campaignDeliveries = delivery.alert.deliveries;
    const campaignSubscribers = new Set(
      campaignDeliveries
        .map((candidate) => candidate.subscriberId)
        .filter(Boolean),
    );
    const campaignRosterIsExact =
      campaignDeliveries.length === 2 &&
      campaignSubscribers.size === 1 &&
      campaignDeliveries.filter(
        (candidate) => candidate.channel === PopulationAlertChannel.EMAIL,
      ).length === 1 &&
      campaignDeliveries.filter(
        (candidate) => candidate.channel === PopulationAlertChannel.SMS,
      ).length === 1;
    if (campaignRosterIsExact) {
      try {
        estimateControlledCampaignCost(campaignDeliveries);
      } catch {
        return false;
      }
    }
    return (
      context.alertId === delivery.alertId &&
      context.alertId === delivery.alert.id &&
      context.programId === delivery.alert.programId &&
      context.programId === program.id &&
      context.programId ===
        process.env.POPULATION_CONTROLLED_LIVE_TEST_PROGRAM_ID &&
      program.rueFacilityProfile.building.organizationId ===
        request.organizationId &&
      program.status === PopulationProgramStatus.ACTIVE &&
      program.governanceMode === PopulationGovernanceMode.DUAL_CONTROL &&
      delivery.alert.type === PopulationAlertType.TEST &&
      delivery.alert.status === PopulationAlertStatus.SENDING &&
      delivery.alert.deliveryModeSnapshot === PopulationDeliveryMode.LIVE &&
      /^EXERCICE\s*\/\s*TEST\b/i.test(delivery.alert.titleFR.trim()) &&
      (!delivery.alert.titleEN?.trim() ||
        /^EXERCISE\s*\/\s*TEST\b/i.test(delivery.alert.titleEN.trim())) &&
      campaignRosterIsExact &&
      Boolean(delivery.alert.approvedById) &&
      !(
        delivery.alert.createdByType === delivery.alert.approvedByType &&
        delivery.alert.createdById === delivery.alert.approvedById
      ) &&
      delivery.channel === request.channel &&
      delivery.status === PopulationDeliveryStatus.SENDING &&
      delivery.suppressionReason === null &&
      destination === normalized &&
      Boolean(request.idempotencyKey) &&
      (request.channel === DemoCommunicationChannel.EMAIL
        ? Boolean(delivery.providerIdempotencyKey) &&
          delivery.providerIdempotencyKey === request.idempotencyKey
        : delivery.idempotencyKey === request.idempotencyKey) &&
      process.env.POPULATION_CONTROLLED_LIVE_TEST_STOP === 'false' &&
      process.env.POPULATION_CONTROLLED_LIVE_TEST_ENABLED === 'true' &&
      controlledPopulationCampaignPinned(process.env, {
        organizationId: request.organizationId,
        programId: context.programId,
        alertId: context.alertId,
      })
    );
  }

  private async isSentinelleDemoEmailException(
    request: DemoCommunicationRequest,
  ): Promise<boolean> {
    if (!isSentinelleDemoEmailCandidate(request) || !request.idempotencyKey)
      return false;
    const allowed = (
      process.env.DEMO_AUTH_EMAIL_LIVE_RECIPIENT_SHA256_ALLOWLIST || ''
    )
      .split(',')
      .map((v) => v.trim().toLowerCase());
    if (!allowed.includes(digest(DEMO_SENTINELLE_EMAIL_RECIPIENT)))
      return false;
    const [account, delivery] = await Promise.all([
      this.prisma.clientUser.findUnique({
        where: { email: DEMO_SENTINELLE_EMAIL_RECIPIENT },
        select: {
          organizationId: true,
          isActive: true,
          client: { select: { isActive: true } },
        },
      }),
      this.prisma.incidentNotificationDelivery.findUnique({
        where: { idempotencyKey: request.idempotencyKey },
        select: {
          organizationId: true,
          channel: true,
          purpose: true,
          recipientHash: true,
          status: true,
          createdAt: true,
          incidentEvent: {
            select: {
              organizationId: true,
              isActive: true,
              status: true,
              building: { select: { organizationId: true } },
            },
          },
        },
      }),
    ]);
    const now = Date.now();
    // Only the canonical dispatch of a fresh active incident may use this
    // recipient exception. Old demo queues cannot become delayed real alerts.
    return (
      account?.organizationId === CORO_DEMO_ORGANIZATION_ID &&
      account.isActive &&
      account.client.isActive &&
      delivery?.organizationId === CORO_DEMO_ORGANIZATION_ID &&
      delivery.channel === 'EMAIL' &&
      delivery.purpose === request.operation &&
      delivery.recipientHash === digest(DEMO_SENTINELLE_EMAIL_RECIPIENT) &&
      delivery.status === 'PROCESSING' &&
      delivery.createdAt.getTime() >= now - 5 * 60_000 &&
      delivery.createdAt.getTime() <= now + 60_000 &&
      delivery.incidentEvent.organizationId === CORO_DEMO_ORGANIZATION_ID &&
      delivery.incidentEvent.building.organizationId ===
        CORO_DEMO_ORGANIZATION_ID &&
      delivery.incidentEvent.isActive &&
      delivery.incidentEvent.status === 'ACTIVE'
    );
  }

  private async isAuthenticationLiveException(
    request: DemoCommunicationRequest,
  ): Promise<boolean> {
    if (
      request.organizationId !== CORO_DEMO_ORGANIZATION_ID ||
      request.channel !== DemoCommunicationChannel.EMAIL ||
      !request.recipient ||
      !AUTHENTICATION_LIVE_OPERATIONS.has(request.operation)
    )
      return false;
    const configured =
      process.env.DEMO_AUTH_EMAIL_LIVE_RECIPIENT_SHA256_ALLOWLIST;
    if (!configured?.trim()) return false;
    const allowed = new Set(
      configured
        .split(',')
        .map((value) => value.trim().toLowerCase())
        .filter((value) => /^[a-f0-9]{64}$/.test(value)),
    );
    if (!allowed.has(digest(request.recipient.trim().toLowerCase()))) {
      return false;
    }
    const normalized = request.recipient.trim().toLowerCase();
    const [user, clientUser] = await Promise.all([
      this.prisma.user.findUnique({
        where: { email: normalized },
        select: { organizationId: true, isActive: true },
      }),
      this.prisma.clientUser.findUnique({
        where: { email: normalized },
        select: {
          organizationId: true,
          isActive: true,
          client: { select: { isActive: true } },
        },
      }),
    ]);
    const eligibleUser =
      user?.organizationId === CORO_DEMO_ORGANIZATION_ID &&
      user.isActive === true;
    const eligibleClientUser =
      clientUser?.organizationId === CORO_DEMO_ORGANIZATION_ID &&
      clientUser.isActive === true &&
      clientUser.client.isActive === true;
    if (request.operation.startsWith('CLIENT_')) return eligibleClientUser;
    if (request.operation.startsWith('DOCUMENT_'))
      return Number(eligibleUser) + Number(eligibleClientUser) === 1;
    if (request.operation === 'SENTINELLE_EMPLOYEE_PIN') {
      // A PIN is an access credential. Keep the existing authentication
      // allowlist and require one active account plus its active employee.
      if (Number(eligibleUser) + Number(eligibleClientUser) !== 1) return false;
      const context = request.payload as {
        employeeId?: unknown;
        buildingId?: unknown;
      } | null;
      if (
        typeof context?.employeeId !== 'string' ||
        typeof context?.buildingId !== 'string'
      )
        return false;
      const employee = await this.prisma.buildingEmployee.findFirst({
        where: {
          id: context.employeeId,
          buildingId: context.buildingId,
          organizationId: CORO_DEMO_ORGANIZATION_ID,
          email: normalized,
          isActive: true,
          building: { organizationId: CORO_DEMO_ORGANIZATION_ID },
        },
        select: { id: true },
      });
      return Boolean(employee);
    }
    if (request.operation === 'PLATFORM_MFA') {
      return Number(eligibleUser) + Number(eligibleClientUser) === 1;
    }
    return eligibleUser;
  }
}

export const DEMO_COMMUNICATION_CHANNELS = DemoCommunicationChannel;
