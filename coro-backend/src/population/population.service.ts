import { buildHalos } from './emergency-map/halos';
import { haversineKm } from './emergency-map/weather';
import { composeAlertSms } from './sms-text';
import { resolveAssetPosition } from './emergency-map/asset-position';
import { controlledOtpAllowed } from './population-controlled-otp';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  PopulationAlertStatus,
  PopulationAlertType,
  PopulationConsentEventType,
  PopulationProgramStatus,
  PopulationSubscriberStatus,
  PopulationVerificationChannel,
  Prisma,
  RueAssessmentStatus,
  PopulationAlertChannel,
  PopulationDeliveryStatus,
  PopulationPreferredLanguage,
  PopulationDeliveryMode,
  PopulationDeliverySuppressionReason,
  PopulationGovernanceMode,
  PopulationOperationalEventStatus,
  CoroActorType,
  PopulationContactChangeStatus,
  PopulationContactChangeType,
  RueImpactZonePurpose,
} from '@prisma/client';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ConfigurePopulationProgramDto } from './dto/population-program.dto';
import { RegisterPopulationSubscriberDto } from './dto/register-population-subscriber.dto';
import { VerifyPopulationSubscriberDto } from './dto/verify-population-subscriber.dto';
import { ResendPopulationVerificationDto } from './dto/resend-population-verification.dto';
import { UnsubscribePopulationSubscriberDto } from './dto/unsubscribe-population-subscriber.dto';
import {
  POPULATION_SMS_CONSENT_SOURCE,
  POPULATION_SMS_CONSENT_SURFACE,
  buildPopulationSmsConsentSnapshot,
} from './population-sms-compliance';
import { PopulationAccessDto } from './dto/population-access.dto';
import { UpdatePopulationPreferencesDto } from './dto/update-population-preferences.dto';
import { CreatePopulationAlertDraftDto } from './dto/create-population-alert-draft.dto';
import { UpdatePopulationAlertDraftDto } from './dto/update-population-alert-draft.dto';
import { PopulationGeospatialService } from './population-geospatial.service';
import { PopulationOperationalEventsService } from './population-operational-events.service';
import { ClosePopulationOperationalEventDto } from './dto/close-population-operational-event.dto';
import {
  PopulationDeliveryService,
  PopulationProviderError,
} from './population-delivery.service';
import { GeocodingService } from '../geocoding/geocoding.service';
import { GeocodingError } from '../geocoding/geocoding.errors';
import { ResolvePopulationLocationDto } from './dto/resolve-population-location.dto';
import { ConfirmPopulationLocationDto } from './dto/confirm-population-location.dto';
import { RequestPopulationAccessByDestinationDto } from './dto/request-population-access-by-destination.dto';
import { VerifyPopulationAccessRequestDto } from './dto/verify-population-access-request.dto';
import { SelectPopulationLocationDto } from './dto/select-population-location.dto';
import type { GeocodingResult } from '../geocoding/geocoding.types';
import { PopulationReadinessService } from './population-readiness.service';
import { POPULATION_DELIVERY_LEASE_MS } from './population-delivery.constants';
import { PhoneNumberService } from '../common/phone/phone-number.service';
import { PopulationSmsSuppressionService } from './population-sms-suppression.service';
import { PhoneNumberError } from '../common/phone/phone-number.errors';
import { populationIdentityLockKey } from './population-identity-lock';
import { PopulationContactCryptoService } from './population-contact-crypto.service';
import {
  ReviewPopulationDispersionBasisDto,
  SetPopulationImpactZoneApprovalDto,
  UpdatePopulationDispersionBasisDto,
  UpdatePopulationImpactZoneGovernanceDto,
  type PopulationGovernanceActor,
} from './dto/population-dispersion-governance.dto';
import {
  PopulationCompassDirection,
  PopulationTargetingMode,
  type PopulationDirectionalPreviewQueryDto,
} from './dto/population-directional-targeting.dto';
import {
  estimateControlledCampaignCost,
  ControlledCampaignCostEstimate,
} from './population-controlled-test-cost';
import { PopulationControlledLiveTestService } from './population-controlled-live-test.service';
import { POPULATION_CONTROLLED_LIVE_TEST_QA_PROGRAM_ID } from './population-controlled-live-test.constants';

const POPULATION_LOCATION_RESOLUTION_PURPOSE = 'POPULATION_LOCATION_RESOLUTION';
const POPULATION_LOCATION_RESOLUTION_TTL_MS = 10 * 60 * 1000;
const POPULATION_LOCATION_TOKEN_VERSION = 'v1';
const POPULATION_LOCATION_TOKEN_AAD = Buffer.from(
  `CORO:${POPULATION_LOCATION_RESOLUTION_PURPOSE}:${POPULATION_LOCATION_TOKEN_VERSION}`,
  'utf8',
);
const POPULATION_LOCATION_SELECTION_PURPOSE = 'POPULATION_LOCATION_SELECTION';
const POPULATION_LOCATION_SELECTION_AAD = Buffer.from(
  `CORO:${POPULATION_LOCATION_SELECTION_PURPOSE}:${POPULATION_LOCATION_TOKEN_VERSION}`,
  'utf8',
);
const POPULATION_ACCESS_REQUEST_PURPOSE = 'POPULATION_ACCESS_REQUEST';
const POPULATION_ACCESS_REQUEST_TOKEN_VERSION = 'v1';
const POPULATION_ACCESS_REQUEST_TTL_MS = 10 * 60 * 1000;
const POPULATION_PENDING_IDENTITY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const POPULATION_ACCESS_REQUEST_PLAINTEXT_BYTES = 512;
const POPULATION_ACCESS_REQUEST_TOKEN_AAD = Buffer.from(
  `CORO:${POPULATION_ACCESS_REQUEST_PURPOSE}:${POPULATION_ACCESS_REQUEST_TOKEN_VERSION}`,
  'utf8',
);

const POPULATION_DELIVERY_MAX_ATTEMPTS = 3;
const POPULATION_DELIVERY_BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000];
// Fournisseur saturé (HTTP 429) : rien n'est parti, on réessaie vite et
// plus longtemps — en urgence, un SMS retardé de 10 s vaut mieux que perdu.
export const POPULATION_DELIVERY_RATE_LIMIT_BACKOFF_MS = [
  2_000, 5_000, 10_000, 20_000, 30_000, 60_000, 60_000,
];
export const POPULATION_DELIVERY_RATE_LIMIT_MAX_ATTEMPTS = 8;
// Plafond absolu de tentatives (requêtes et réservations).
const POPULATION_DELIVERY_MAX_TOTAL_ATTEMPTS =
  POPULATION_DELIVERY_RATE_LIMIT_MAX_ATTEMPTS;
// Envoi en urgence (déc. 2026) : lots plus gros, plus d'envois en parallèle,
// et le passage continue tant qu'il reste des messages (voir
// POPULATION_DELIVERY_TICK_BUDGET_MS). Le débit réel est borné par le
// limiteur par canal (delivery-rate-limiter.ts), réglé sous les limites
// de l'API Brevo.
export const POPULATION_DELIVERY_DEFAULT_BATCH_SIZE = 500;
export const POPULATION_DELIVERY_MAX_BATCH_SIZE = 2_000;
export const POPULATION_DELIVERY_DEFAULT_CONCURRENCY = 40;
export const POPULATION_DELIVERY_MAX_CONCURRENCY = 80;
export const POPULATION_DELIVERY_TICK_BUDGET_MS = 50_000;
// Premier lot traité pendant la requête d'envoi (réponse en ~1 à 2 s).
export const POPULATION_DELIVERY_FIRST_BATCH_SIZE = 100;

/**
 * Plafond horaire de codes de vérification par programme (audit M7-03) :
 * la limite par adresse IP n'empêche pas d'envoyer des codes vers beaucoup
 * de numéros différents. Au-delà, l'inscription est mise en pause une heure
 * (coût SMS protégé, alerte dans les journaux). Réglable par
 * POPULATION_OTP_HOURLY_CAP_PER_PROGRAM (défaut 600).
 */
export async function assertVerificationBudget(
  db: { populationVerification: { count: (args: any) => PromiseLike<number> } },
  subscriberId: string,
) {
  const cap = Number(process.env.POPULATION_OTP_HOURLY_CAP_PER_PROGRAM);
  const limit = Number.isInteger(cap) && cap > 0 ? cap : 600;
  // One count: every code issued in the last hour for the subscriber's program.
  const recent = await db.populationVerification.count({
    where: {
      subscriber: {
        program: { subscribers: { some: { id: subscriberId } } },
      },
      createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) },
    },
  });
  if (recent >= limit) {
    new Logger('PopulationOtpBudget').warn(
      `Plafond horaire de codes atteint (abonné ${subscriberId}, ${recent}/${limit})`,
    );
    throw new HttpException(
      "Trop d'inscriptions en cours pour ce programme. Réessayez dans quelques minutes.",
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

export function populationDeliveryConcurrency(): number {
  const value = Number(process.env.POPULATION_DELIVERY_CONCURRENCY);
  return Number.isInteger(value) && value >= 1
    ? Math.min(value, POPULATION_DELIVERY_MAX_CONCURRENCY)
    : POPULATION_DELIVERY_DEFAULT_CONCURRENCY;
}

export const DISPERSION_REQUIRED_FIELDS = [
  'dispersionSourceFileId',
  'dispersionModelName',
  'dispersionStudyTitle',
  'dispersionStudyReference',
  'dispersionStudyDate',
  'toxicEndpointName',
  'toxicEndpointConcentrationPpm',
  'toxicEndpointAveragingTimeSeconds',
  'windSpeedMetersPerSecond',
  'atmosphericStabilityClass',
  'releaseDurationSeconds',
  'receptorHeightMeters',
  'dispersionAssumptions',
  'dispersionLimitations',
] as const;

type DispersionSourceDocumentState = {
  visibility: string;
  status: string;
  lifecycleState: string | null;
  revokedAt: Date | null;
  expiresAt: Date | null;
  supersededEffectiveAt: Date | null;
};
// PHONE-01A: existing Population programs are Canadian. Keeping the context
// explicit allows a later program -> site -> organization resolver.
const POPULATION_PHONE_CONTEXT = {
  defaultCountry: 'CA' as const,
  purpose: 'SMS' as const,
};

type PopulationLocationResolutionPayload = {
  purpose: typeof POPULATION_LOCATION_RESOLUTION_PURPOSE;
  subscriberId: string;
  programId: string;
  latitude: number;
  longitude: number;
  iat: number;
  exp: number;
  jti: string;
};

type PopulationLocationSelectionPayload = {
  purpose: typeof POPULATION_LOCATION_SELECTION_PURPOSE;
  subscriberId: string;
  programId: string;
  latitude: number;
  longitude: number;
  normalizedAddress: GeocodingResult['normalizedAddress'];
  iat: number;
  exp: number;
  jti: string;
};

type PopulationAccessRequestPayload = {
  purpose: typeof POPULATION_ACCESS_REQUEST_PURPOSE;
  programId: string;
  subscriberId: string;
  verificationId: string;
  channel: PopulationVerificationChannel;
  iat: number;
  exp: number;
  jti: string;
};

@Injectable()
export class PopulationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly populationGeospatialService: PopulationGeospatialService,
    private readonly populationDeliveryService: PopulationDeliveryService,
    private readonly geocodingService: GeocodingService,
    private readonly readiness: PopulationReadinessService,
    private readonly operationalEvents: PopulationOperationalEventsService,
    private readonly phoneNumbers: PhoneNumberService,
    @Optional()
    private readonly smsSuppressions?: PopulationSmsSuppressionService,
    @Optional()
    private readonly contactCrypto?: PopulationContactCryptoService,
    @Optional()
    private readonly controlledLiveTest?: PopulationControlledLiveTestService,
  ) {}

  private async isSmsGloballySuppressed(phoneCanonical: string) {
    if (this.smsSuppressions) {
      return this.smsSuppressions.isSuppressed(phoneCanonical);
    }
    const authority = this.prisma.populationSmsSuppression;
    if (!authority) return false;
    const suppression = await authority.findUnique({
      where: { phoneCanonical },
      select: { id: true },
    });
    return Boolean(suppression);
  }

  private smsDestination(subscriber: {
    phone: string | null;
    phoneCanonical?: string | null;
  }): string | null {
    return subscriber.phoneCanonical ?? subscriber.phone;
  }

  private normalizePopulationPhone(input: string): string {
    try {
      return this.phoneNumbers.normalizePhoneNumber(
        input,
        POPULATION_PHONE_CONTEXT,
      ).canonical;
    } catch (error) {
      if (error instanceof PhoneNumberError) {
        throw new BadRequestException('Le numéro de téléphone est invalide');
      }
      throw error;
    }
  }

  private tryNormalizeLegacyPopulationPhone(
    input: string | null,
  ): string | null {
    if (!input) return null;
    try {
      return this.phoneNumbers.normalizePhoneNumber(
        input,
        POPULATION_PHONE_CONTEXT,
      ).canonical;
    } catch {
      return null;
    }
  }

  private maskPopulationPhone(subscriber: {
    phone: string | null;
    phoneCanonical?: string | null;
  }): string | null {
    const canonical =
      subscriber.phoneCanonical ??
      this.tryNormalizeLegacyPopulationPhone(subscriber.phone);
    if (canonical) return this.phoneNumbers.maskPhoneNumber(canonical);
    if (!subscriber.phone) return null;
    return `${'*'.repeat(Math.max(subscriber.phone.length - 4, 0))}${subscriber.phone.slice(-4)}`;
  }

  private canReceiveSms(
    program: { smsEnabled: boolean },
    subscriber: {
      smsEnabled: boolean;
      phone: string | null;
      phoneCanonical?: string | null;
    },
  ) {
    return Boolean(
      subscriber.smsEnabled &&
      program.smsEnabled &&
      this.smsDestination(subscriber),
    );
  }

  private canReceiveEmail(
    program: { emailEnabled: boolean },
    subscriber: { emailEnabled: boolean; email: string | null },
  ) {
    return Boolean(
      subscriber.emailEnabled && program.emailEnabled && subscriber.email,
    );
  }

  private async sendSubscriberOtp(data: {
    programId: string;
    channel: PopulationVerificationChannel;
    destination: string;
    code: string;
    preferredLanguage: PopulationPreferredLanguage;
    purpose: 'VERIFICATION' | 'ACCESS';
  }): Promise<'SENT' | 'FAILED'> {
    const programScope = await this.prisma.populationProgram.findUnique({
      where: { id: data.programId },
      select: {
        rueFacilityProfile: {
          select: { building: { select: { id: true, organizationId: true } } },
        },
      },
    });
    if (!programScope) return 'FAILED';
    const organizationId =
      programScope.rueFacilityProfile.building.organizationId;
    const english = data.preferredLanguage === PopulationPreferredLanguage.EN;
    const isAccess = data.purpose === 'ACCESS';

    try {
      if (data.channel === PopulationVerificationChannel.SMS) {
        const canonical = this.normalizePopulationPhone(data.destination);
        if (await this.isSmsGloballySuppressed(canonical)) {
          return 'FAILED';
        }
        const message = english
          ? `CORO Sentinelle Population: your ${isAccess ? 'access' : 'verification'} code is ${data.code}. Valid for 10 minutes.`
          : `CORO Sentinelle Population : votre code ${isAccess ? "d'accès" : 'de vérification'} est ${data.code}. Valide 10 minutes.`;
        await this.populationDeliveryService.sendSms(
          data.destination,
          message,
          organizationId,
          'POPULATION_SUBSCRIBER_OTP',
          undefined,
          undefined,
          data.programId,
          { buildingId: programScope.rueFacilityProfile.building.id },
        );
      } else {
        const subject = english
          ? `Your ${isAccess ? 'access' : 'verification'} code - Sentinelle Population`
          : `Votre code ${isAccess ? "d'accès" : 'de vérification'} - Sentinelle Population`;
        const intro = english
          ? `Your ${isAccess ? 'access' : 'verification'} code is`
          : `Votre code ${isAccess ? "d'accès" : 'de vérification'} est`;
        const expiry = english
          ? 'It expires in 10 minutes. If you did not request this code, you can ignore this email.'
          : "Il expire dans 10 minutes. Si vous n'avez pas demandé ce code, vous pouvez ignorer ce courriel.";
        await this.populationDeliveryService.sendEmail({
          destination: data.destination,
          subject,
          html: `<p>${intro} <strong>${data.code}</strong>.</p><p>${expiry}</p>`,
          organizationId,
          operation: 'POPULATION_SUBSCRIBER_OTP',
          populationOtpProgramId: data.programId,
        });
      }
      return 'SENT';
    } catch {
      return 'FAILED';
    }
  }

  /**
   * Charge le profil RUE d'un bâtiment.
   *
   * Cette méthode constitue la frontière métier commune entre :
   * - le futur configurateur PUE;
   * - Sentinelle Population;
   * - les futures données d'intervention.
   */
  async getRueFacilityProfile(buildingId: string) {
    const profile = await this.prisma.rueFacilityProfile.findUnique({
      where: { buildingId },
      include: {
        populationProgram: true,
      },
    });

    if (!profile) {
      throw new NotFoundException(
        'Aucun profil RUE n’est configuré pour ce bâtiment',
      );
    }

    return profile;
  }

  /**
   * Vérifie qu'un site est réglementairement admissible
   * à Sentinelle Population.
   *
   * IMPORTANT :
   * être une installation industrielle ne suffit jamais.
   */
  async assertPopulationEligible(buildingId: string) {
    const profile = await this.getRueFacilityProfile(buildingId);

    if (profile.assessmentStatus !== RueAssessmentStatus.CONFIRMED_SUBJECT) {
      throw new BadRequestException(
        'Le site n’est pas confirmé comme assujetti au RUE',
      );
    }

    return profile;
  }

  /**
   * Vérifie que Sentinelle Population est réellement activé
   * et opérationnel pour le site.
   *
   * RUE applicable et Population activé sont deux états distincts.
   */

  async validateProgramReadiness(buildingId: string) {
    const profile = await this.assertPopulationEligible(buildingId);

    const program = await this.prisma.populationProgram.findUnique({
      where: {
        rueFacilityProfileId: profile.id,
      },
    });

    const missingRequirements: string[] = [];

    if (!program) {
      return {
        ready: false,
        missingRequirements: ['PROGRAM_NOT_CONFIGURED'],
      };
    }

    if (!program.publicSlug?.trim()) {
      missingRequirements.push('PUBLIC_SLUG_REQUIRED');
    }

    if (!program.nameFR?.trim()) {
      missingRequirements.push('NAME_FR_REQUIRED');
    }

    if (!program.smsEnabled && !program.emailEnabled) {
      missingRequirements.push('DELIVERY_CHANNEL_REQUIRED');
    }

    if (!program.privacyTextFR?.trim()) {
      missingRequirements.push('PRIVACY_TEXT_FR_REQUIRED');
    }

    if (!program.consentTextFR?.trim()) {
      missingRequirements.push('CONSENT_TEXT_FR_REQUIRED');
    }

    if (!program.consentVersion?.trim()) {
      missingRequirements.push('CONSENT_VERSION_REQUIRED');
    }

    const scenarios = await this.prisma.rueEmergencyScenario.findMany({
      where: {
        facilityProfileId: profile.id,
        isActive: true,
      },
      include: {
        dispersionSourceFile: {
          select: {
            visibility: true,
            status: true,
            lifecycleState: true,
            revokedAt: true,
            expiresAt: true,
            supersededEffectiveAt: true,
          },
        },
        impactZones: {
          where: {
            isActive: true,
          },
        },
      },
    });

    const operationalScenarioExists = scenarios.some((scenario) => {
      if (!scenario.validatedAt) {
        return false;
      }

      if (!scenario.defaultProtectiveAction) {
        return false;
      }

      if (!scenario.publicInstructionFR?.trim()) {
        return false;
      }

      const eligibleZones = scenario.impactZones.some(
        (zone) =>
          Boolean(zone.validatedAt) &&
          (Boolean(zone.geometry) || zone.maxDistanceKm != null) &&
          Boolean(zone.protectiveAction) &&
          Boolean(zone.instructionFR?.trim()) &&
          (program.deliveryMode !== PopulationDeliveryMode.LIVE ||
            (zone.approvedForAlerting &&
              zone.purpose !== RueImpactZonePurpose.MODELED_IMPACT)),
      );

      if (!eligibleZones) return false;

      return (
        program.deliveryMode !== PopulationDeliveryMode.LIVE ||
        (this.getDispersionBasisMissingFields(scenario).length === 0 &&
          Boolean(scenario.dispersionReviewedAt))
      );
    });

    if (!operationalScenarioExists) {
      missingRequirements.push('OPERATIONAL_SCENARIO_REQUIRED');
    }

    return {
      ready: missingRequirements.length === 0,
      missingRequirements,
    };
  }

  async markReady(buildingId: string) {
    const profile = await this.assertPopulationEligible(buildingId);

    const readiness = await this.validateProgramReadiness(buildingId);

    if (!readiness.ready) {
      throw new BadRequestException({
        message: 'Le programme Sentinelle Population n’est pas prêt',
        missingRequirements: readiness.missingRequirements,
      });
    }

    const program = await this.prisma.populationProgram.findUnique({
      where: {
        rueFacilityProfileId: profile.id,
      },
    });

    if (!program) {
      throw new NotFoundException(
        'Aucun programme Sentinelle Population n’est configuré',
      );
    }

    if (program.status === PopulationProgramStatus.ARCHIVED) {
      throw new BadRequestException(
        'Un programme archivé ne peut pas être remis en état READY',
      );
    }

    if (program.status === PopulationProgramStatus.ACTIVE) {
      throw new BadRequestException(
        'Un programme actif ne peut pas être replacé en état READY',
      );
    }

    if (program.status === PopulationProgramStatus.SUSPENDED) {
      throw new BadRequestException(
        'Un programme suspendu doit être réactivé par le workflow d’activation',
      );
    }

    if (program.status === PopulationProgramStatus.READY) {
      return program;
    }

    return this.prisma.populationProgram.update({
      where: {
        id: program.id,
      },
      data: {
        status: PopulationProgramStatus.READY,
      },
    });
  }

  async activateProgram(buildingId: string) {
    const profile = await this.assertPopulationEligible(buildingId);

    const readiness = await this.validateProgramReadiness(buildingId);

    if (!readiness.ready) {
      throw new BadRequestException({
        message:
          'Le programme Sentinelle Population n’est pas prêt à être activé',
        missingRequirements: readiness.missingRequirements,
      });
    }

    const program = await this.prisma.populationProgram.findUnique({
      where: {
        rueFacilityProfileId: profile.id,
      },
    });

    if (!program) {
      throw new NotFoundException(
        'Aucun programme Sentinelle Population n’est configuré',
      );
    }

    if (program.status === PopulationProgramStatus.ARCHIVED) {
      throw new BadRequestException(
        'Un programme archivé ne peut pas être activé',
      );
    }

    if (
      program.status !== PopulationProgramStatus.READY &&
      program.status !== PopulationProgramStatus.SUSPENDED &&
      program.status !== PopulationProgramStatus.ACTIVE
    ) {
      throw new BadRequestException(
        'Le programme doit être READY ou SUSPENDED avant son activation',
      );
    }

    if (
      program.status === PopulationProgramStatus.ACTIVE &&
      profile.populationEnabled
    ) {
      return program;
    }

    const now = new Date();

    const [, activatedProgram] = await this.prisma.$transaction([
      this.prisma.rueFacilityProfile.update({
        where: {
          id: profile.id,
        },
        data: {
          populationEnabled: true,
        },
      }),

      this.prisma.populationProgram.update({
        where: {
          id: program.id,
        },
        data: {
          status: PopulationProgramStatus.ACTIVE,
          activatedAt: program.activatedAt ?? now,
          suspendedAt: null,
        },
      }),
    ]);

    return activatedProgram;
  }

  async suspendProgram(buildingId: string) {
    const profile = await this.assertPopulationEligible(buildingId);

    const program = await this.prisma.populationProgram.findUnique({
      where: {
        rueFacilityProfileId: profile.id,
      },
    });

    if (!program) {
      throw new NotFoundException(
        'Aucun programme Sentinelle Population n’est configuré',
      );
    }

    if (program.status === PopulationProgramStatus.ARCHIVED) {
      throw new BadRequestException(
        'Un programme archivé ne peut pas être suspendu',
      );
    }

    if (program.status === PopulationProgramStatus.SUSPENDED) {
      if (!profile.populationEnabled) {
        return program;
      }

      const [, suspendedProgram] = await this.prisma.$transaction([
        this.prisma.rueFacilityProfile.update({
          where: {
            id: profile.id,
          },
          data: {
            populationEnabled: false,
          },
        }),

        this.prisma.populationProgram.update({
          where: {
            id: program.id,
          },
          data: {
            suspendedAt: program.suspendedAt ?? new Date(),
          },
        }),
      ]);

      return suspendedProgram;
    }

    if (program.status !== PopulationProgramStatus.ACTIVE) {
      throw new BadRequestException(
        'Seul un programme ACTIVE peut être suspendu',
      );
    }

    const now = new Date();

    const [, suspendedProgram] = await this.prisma.$transaction([
      this.prisma.rueFacilityProfile.update({
        where: {
          id: profile.id,
        },
        data: {
          populationEnabled: false,
        },
      }),

      this.prisma.populationProgram.update({
        where: {
          id: program.id,
        },
        data: {
          status: PopulationProgramStatus.SUSPENDED,
          suspendedAt: now,
        },
      }),
    ]);

    return suspendedProgram;
  }

  async archiveProgram(buildingId: string) {
    const profile = await this.assertPopulationEligible(buildingId);

    const program = await this.prisma.populationProgram.findUnique({
      where: {
        rueFacilityProfileId: profile.id,
      },
    });

    if (!program) {
      throw new NotFoundException(
        'Aucun programme Sentinelle Population n’est configuré',
      );
    }

    if (program.status === PopulationProgramStatus.ARCHIVED) {
      if (!profile.populationEnabled) {
        return program;
      }

      const [, archivedProgram] = await this.prisma.$transaction([
        this.prisma.rueFacilityProfile.update({
          where: {
            id: profile.id,
          },
          data: {
            populationEnabled: false,
          },
        }),

        this.prisma.populationProgram.update({
          where: {
            id: program.id,
          },
          data: {
            archivedAt: program.archivedAt ?? new Date(),
          },
        }),
      ]);

      return archivedProgram;
    }

    if (
      program.status !== PopulationProgramStatus.ACTIVE &&
      program.status !== PopulationProgramStatus.SUSPENDED
    ) {
      throw new BadRequestException(
        'Seul un programme ACTIVE ou SUSPENDED peut être archivé',
      );
    }

    const now = new Date();

    const [, archivedProgram] = await this.prisma.$transaction([
      this.prisma.rueFacilityProfile.update({
        where: {
          id: profile.id,
        },
        data: {
          populationEnabled: false,
        },
      }),

      this.prisma.populationProgram.update({
        where: {
          id: program.id,
        },
        data: {
          status: PopulationProgramStatus.ARCHIVED,
          archivedAt: now,
        },
      }),
    ]);

    return archivedProgram;
  }

  async assertPopulationOperational(buildingId: string) {
    const profile = await this.assertPopulationEligible(buildingId);

    if (!profile.populationEnabled) {
      throw new BadRequestException(
        'Sentinelle Population n’est pas activé pour ce site',
      );
    }

    if (
      !profile.populationProgram ||
      profile.populationProgram.status !== PopulationProgramStatus.ACTIVE
    ) {
      throw new BadRequestException(
        'Le programme Sentinelle Population n’est pas actif',
      );
    }

    return profile;
  }

  /**
   * Retourne les informations publiques d'un programme Sentinelle Population.
   *
   * Un programme n'est publiquement accessible que si :
   * - son statut est ACTIVE;
   * - le site est toujours confirmé assujetti au RUE;
   * - Sentinelle Population est activé pour le site.
   *
   * Les informations internes utilisées pour effectuer cette vérification
   * ne sont jamais retournées au public.
   */
  async getPublicProgram(publicSlug: string) {
    const program = await this.prisma.populationProgram.findUnique({
      where: {
        publicSlug,
      },
      select: {
        publicSlug: true,

        nameFR: true,
        nameEN: true,

        descriptionFR: true,
        descriptionEN: true,

        publicPhone: true,
        publicEmail: true,
        websiteUrl: true,

        registrationEnabled: true,

        smsEnabled: true,
        emailEnabled: true,

        privacyTextFR: true,
        privacyTextEN: true,

        consentTextFR: true,
        consentTextEN: true,

        consentVersion: true,

        status: true,

        rueFacilityProfile: {
          select: {
            assessmentStatus: true,
            populationEnabled: true,
            building: {
              select: {
                name: true,
                address: true,
                city: true,
                province: true,
                postalCode: true,
              },
            },
          },
        },
      },
    });

    if (
      !program ||
      program.status !== PopulationProgramStatus.ACTIVE ||
      program.rueFacilityProfile.assessmentStatus !==
        RueAssessmentStatus.CONFIRMED_SUBJECT ||
      !program.rueFacilityProfile.populationEnabled
    ) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    const { status: _status, rueFacilityProfile, ...publicProgram } = program;

    return {
      ...publicProgram,
      site: {
        name: rueFacilityProfile.building.name,
        address: rueFacilityProfile.building.address,
        city: rueFacilityProfile.building.city,
        province: rueFacilityProfile.building.province,
        postalCode: rueFacilityProfile.building.postalCode,
      },
    };
  }

  private generateVerificationCode() {
    return randomInt(100000, 1000000).toString();
  }

  private getOtpSecret() {
    const secret = process.env.POPULATION_OTP_SECRET;

    if (!secret) {
      throw new Error('POPULATION_OTP_SECRET doit être configuré');
    }

    return secret;
  }

  private getPopulationAccessSecret() {
    const secret = process.env.POPULATION_ACCESS_SECRET;

    if (!secret) {
      throw new Error('POPULATION_ACCESS_SECRET doit être configuré');
    }

    return secret;
  }

  private getPopulationLocationTokenKey() {
    const secret = process.env.POPULATION_LOCATION_TOKEN_SECRET?.trim();
    const unavailable = () =>
      new ServiceUnavailableException(
        'Résolution de localisation temporairement indisponible',
      );

    if (!secret) throw unavailable();

    let key: Buffer;
    if (/^[0-9a-fA-F]{64}$/.test(secret)) {
      key = Buffer.from(secret, 'hex');
    } else if (/^(?:[A-Za-z0-9+/]{4}){10}[A-Za-z0-9+/]{3}=$/.test(secret)) {
      key = Buffer.from(secret, 'base64');
    } else {
      throw unavailable();
    }

    if (key.length !== 32) throw unavailable();
    return key;
  }

  private getPopulationAccessRequestTokenKey() {
    const secret = process.env.POPULATION_ACCESS_REQUEST_TOKEN_SECRET?.trim();
    const unavailable = () =>
      new ServiceUnavailableException(
        'Récupération d’accès temporairement indisponible',
      );

    if (!secret) throw unavailable();
    const key = /^[0-9a-fA-F]{64}$/.test(secret)
      ? Buffer.from(secret, 'hex')
      : /^(?:[A-Za-z0-9+/]{4}){10}[A-Za-z0-9+/]{3}=$/.test(secret)
        ? Buffer.from(secret, 'base64')
        : null;
    if (!key || key.length !== 32) throw unavailable();
    return key;
  }

  private createPopulationAccessRequestToken(
    payload: PopulationAccessRequestPayload,
    key: Buffer,
  ) {
    const serialized = Buffer.from(JSON.stringify(payload), 'utf8');
    if (serialized.length > POPULATION_ACCESS_REQUEST_PLAINTEXT_BYTES) {
      throw new ServiceUnavailableException(
        'Récupération d’accès temporairement indisponible',
      );
    }
    const plaintext = Buffer.alloc(
      POPULATION_ACCESS_REQUEST_PLAINTEXT_BYTES,
      0x20,
    );
    serialized.copy(plaintext);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(POPULATION_ACCESS_REQUEST_TOKEN_AAD);
    const ciphertext = Buffer.concat([
      cipher.update(plaintext),
      cipher.final(),
    ]);
    return [
      POPULATION_ACCESS_REQUEST_TOKEN_VERSION,
      iv.toString('base64url'),
      ciphertext.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
    ].join('.');
  }

  private verifyPopulationAccessRequestToken(
    token: string,
  ): PopulationAccessRequestPayload {
    const invalid = () =>
      new BadRequestException('Code d’accès invalide ou expiré');
    const parts = token.split('.');
    if (
      parts.length !== 4 ||
      parts[0] !== POPULATION_ACCESS_REQUEST_TOKEN_VERSION
    ) {
      throw invalid();
    }
    const [, encodedIv, encodedCiphertext, encodedTag] = parts;
    const iv = Buffer.from(encodedIv, 'base64url');
    const ciphertext = Buffer.from(encodedCiphertext, 'base64url');
    const tag = Buffer.from(encodedTag, 'base64url');
    if (
      iv.length !== 12 ||
      ciphertext.length !== POPULATION_ACCESS_REQUEST_PLAINTEXT_BYTES ||
      tag.length !== 16
    ) {
      throw invalid();
    }

    const key = this.getPopulationAccessRequestTokenKey();
    let payload: Partial<PopulationAccessRequestPayload>;
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(POPULATION_ACCESS_REQUEST_TOKEN_AAD);
      decipher.setAuthTag(tag);
      payload = JSON.parse(
        Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
          'utf8',
        ),
      );
    } catch {
      throw invalid();
    }

    if (
      payload.purpose !== POPULATION_ACCESS_REQUEST_PURPOSE ||
      typeof payload.programId !== 'string' ||
      typeof payload.subscriberId !== 'string' ||
      typeof payload.verificationId !== 'string' ||
      !Object.values(PopulationVerificationChannel).includes(
        payload.channel!,
      ) ||
      typeof payload.iat !== 'number' ||
      !Number.isFinite(payload.iat) ||
      payload.iat > Date.now() ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now() ||
      typeof payload.jti !== 'string' ||
      !payload.jti
    ) {
      throw invalid();
    }
    return payload as PopulationAccessRequestPayload;
  }

  private createSubscriberAccessToken(subscriberId: string, programId: string) {
    const payload = {
      subscriberId,
      programId,
      exp: Date.now() + 30 * 60 * 1000,
    };

    const encodedPayload = Buffer.from(JSON.stringify(payload)).toString(
      'base64url',
    );

    const signature = createHmac('sha256', this.getPopulationAccessSecret())
      .update(encodedPayload)
      .digest('base64url');

    return `${encodedPayload}.${signature}`;
  }

  private verifySubscriberAccessToken(
    token: string,
    expectedSubscriberId: string,
    expectedProgramId: string,
  ) {
    const parts = token.split('.');

    if (parts.length !== 2) {
      throw new BadRequestException('Jeton d’accès invalide');
    }

    const [encodedPayload, suppliedSignature] = parts;

    const expectedSignature = createHmac(
      'sha256',
      this.getPopulationAccessSecret(),
    )
      .update(encodedPayload)
      .digest('base64url');

    const suppliedBuffer = Buffer.from(suppliedSignature, 'utf8');

    const expectedBuffer = Buffer.from(expectedSignature, 'utf8');

    if (
      suppliedBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(suppliedBuffer, expectedBuffer)
    ) {
      throw new BadRequestException('Jeton d’accès invalide');
    }

    let payload: {
      subscriberId?: string;
      programId?: string;
      exp?: number;
    };

    try {
      payload = JSON.parse(
        Buffer.from(encodedPayload, 'base64url').toString('utf8'),
      );
    } catch {
      throw new BadRequestException('Jeton d’accès invalide');
    }

    if (
      payload.subscriberId !== expectedSubscriberId ||
      payload.programId !== expectedProgramId ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now()
    ) {
      throw new BadRequestException('Jeton d’accès invalide ou expiré');
    }

    return payload;
  }

  /** Shared server-side citizen authorization boundary for scoped services. */
  assertSubscriberAccessToken(
    token: string,
    expectedSubscriberId: string,
    expectedProgramId: string,
  ) {
    return this.verifySubscriberAccessToken(
      token,
      expectedSubscriberId,
      expectedProgramId,
    );
  }

  private createLocationResolutionToken(
    subscriberId: string,
    programId: string,
    result: Awaited<ReturnType<GeocodingService['geocode']>>,
    key: Buffer,
  ) {
    const issuedAt = Date.now();
    const payload: PopulationLocationResolutionPayload = {
      purpose: POPULATION_LOCATION_RESOLUTION_PURPOSE,
      subscriberId,
      programId,
      latitude: result.latitude,
      longitude: result.longitude,
      iat: issuedAt,
      exp: issuedAt + POPULATION_LOCATION_RESOLUTION_TTL_MS,
      jti: randomUUID(),
    };
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(POPULATION_LOCATION_TOKEN_AAD);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(payload), 'utf8'),
      cipher.final(),
    ]);
    const authenticationTag = cipher.getAuthTag();

    return {
      token: [
        POPULATION_LOCATION_TOKEN_VERSION,
        iv.toString('base64url'),
        ciphertext.toString('base64url'),
        authenticationTag.toString('base64url'),
      ].join('.'),
      expiresAt: payload.exp,
    };
  }

  private createLocationSelectionToken(
    subscriberId: string,
    programId: string,
    result: GeocodingResult,
    key: Buffer,
    issuedAt: number,
  ) {
    const payload: PopulationLocationSelectionPayload = {
      purpose: POPULATION_LOCATION_SELECTION_PURPOSE,
      subscriberId,
      programId,
      latitude: result.latitude,
      longitude: result.longitude,
      normalizedAddress: result.normalizedAddress,
      iat: issuedAt,
      exp: issuedAt + POPULATION_LOCATION_RESOLUTION_TTL_MS,
      jti: randomUUID(),
    };
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(POPULATION_LOCATION_SELECTION_AAD);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(payload), 'utf8'),
      cipher.final(),
    ]);
    return [
      POPULATION_LOCATION_TOKEN_VERSION,
      iv.toString('base64url'),
      ciphertext.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
    ].join('.');
  }

  verifyLocationSelectionToken(
    token: string,
    expectedSubscriberId: string,
    expectedProgramId: string,
  ): PopulationLocationSelectionPayload {
    const invalidToken = () =>
      new BadRequestException('Sélection de localisation invalide ou expirée');
    const parts = token.split('.');
    if (parts.length !== 4 || parts[0] !== POPULATION_LOCATION_TOKEN_VERSION) {
      throw invalidToken();
    }
    const [, encodedIv, encodedCiphertext, encodedTag] = parts;
    const iv = Buffer.from(encodedIv, 'base64url');
    const ciphertext = Buffer.from(encodedCiphertext, 'base64url');
    const tag = Buffer.from(encodedTag, 'base64url');
    if (iv.length !== 12 || !ciphertext.length || tag.length !== 16) {
      throw invalidToken();
    }

    let payload: Partial<PopulationLocationSelectionPayload>;
    try {
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.getPopulationLocationTokenKey(),
        iv,
      );
      decipher.setAAD(POPULATION_LOCATION_SELECTION_AAD);
      decipher.setAuthTag(tag);
      payload = JSON.parse(
        Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
          'utf8',
        ),
      );
    } catch {
      throw invalidToken();
    }

    const address = payload.normalizedAddress;
    if (
      payload.purpose !== POPULATION_LOCATION_SELECTION_PURPOSE ||
      payload.subscriberId !== expectedSubscriberId ||
      payload.programId !== expectedProgramId ||
      !Number.isFinite(payload.latitude) ||
      !Number.isFinite(payload.longitude) ||
      payload.latitude! < -90 ||
      payload.latitude! > 90 ||
      payload.longitude! < -180 ||
      payload.longitude! > 180 ||
      !address ||
      address.country !== 'CA' ||
      typeof address.province !== 'string' ||
      !address.province ||
      typeof payload.iat !== 'number' ||
      !Number.isFinite(payload.iat) ||
      payload.iat > Date.now() ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now() ||
      typeof payload.jti !== 'string' ||
      !payload.jti
    ) {
      throw invalidToken();
    }
    return payload as PopulationLocationSelectionPayload;
  }

  verifyLocationResolutionToken(
    token: string,
    expectedSubscriberId: string,
    expectedProgramId: string,
  ): PopulationLocationResolutionPayload {
    const invalidToken = () =>
      new BadRequestException(
        'Jeton de résolution de localisation invalide ou expiré',
      );
    const parts = token.split('.');
    if (parts.length !== 4 || parts[0] !== POPULATION_LOCATION_TOKEN_VERSION) {
      throw invalidToken();
    }

    const [, encodedIv, encodedCiphertext, encodedAuthenticationTag] = parts;
    const iv = Buffer.from(encodedIv, 'base64url');
    const ciphertext = Buffer.from(encodedCiphertext, 'base64url');
    const authenticationTag = Buffer.from(
      encodedAuthenticationTag,
      'base64url',
    );
    if (
      iv.length !== 12 ||
      !ciphertext.length ||
      authenticationTag.length !== 16
    ) {
      throw invalidToken();
    }

    const key = this.getPopulationLocationTokenKey();
    let payload: Partial<PopulationLocationResolutionPayload>;
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(POPULATION_LOCATION_TOKEN_AAD);
      decipher.setAuthTag(authenticationTag);
      const plaintext = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString('utf8');
      payload = JSON.parse(plaintext);
    } catch {
      throw invalidToken();
    }

    if (
      payload.purpose !== POPULATION_LOCATION_RESOLUTION_PURPOSE ||
      payload.subscriberId !== expectedSubscriberId ||
      payload.programId !== expectedProgramId ||
      !Number.isFinite(payload.latitude) ||
      !Number.isFinite(payload.longitude) ||
      payload.latitude! < -90 ||
      payload.latitude! > 90 ||
      payload.longitude! < -180 ||
      payload.longitude! > 180 ||
      typeof payload.iat !== 'number' ||
      !Number.isFinite(payload.iat) ||
      payload.iat > Date.now() ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now() ||
      typeof payload.jti !== 'string' ||
      !payload.jti
    ) {
      throw invalidToken();
    }

    return payload as PopulationLocationResolutionPayload;
  }

  private translateGeocodingError(error: unknown): never {
    if (!(error instanceof GeocodingError)) {
      throw new ServiceUnavailableException(
        'Résolution de localisation temporairement indisponible',
      );
    }
    if (error.code === 'GEOCODING_INVALID_INPUT') {
      throw new BadRequestException('Adresse invalide');
    }
    if (error.code === 'GEOCODING_NO_RESULT') {
      throw new UnprocessableEntityException('Adresse introuvable');
    }
    if (error.code === 'GEOCODING_AMBIGUOUS_RESULT') {
      throw new UnprocessableEntityException(
        'Adresse ambiguë; veuillez la préciser',
      );
    }
    throw new ServiceUnavailableException(
      'Résolution de localisation temporairement indisponible',
    );
  }

  private hashVerificationCode(code: string) {
    return createHmac('sha256', this.getOtpSecret()).update(code).digest('hex');
  }

  private verificationCodeMatches(code: string, codeHash: string) {
    const submittedHash = Buffer.from(this.hashVerificationCode(code), 'hex');

    const storedHash = Buffer.from(codeHash, 'hex');

    if (submittedHash.length !== storedHash.length) {
      return false;
    }

    return timingSafeEqual(submittedHash, storedHash);
  }

  private accessRequestResponse() {
    return {
      accepted: true,
      message:
        'Si les informations fournies sont admissibles, un code d’accès sera transmis.',
    };
  }

  /**
   * Inscrit un citoyen à un programme Sentinelle Population.
   *
   * L'inscription n'active jamais immédiatement l'abonné :
   * la vérification du téléphone ou du courriel sera effectuée
   * par le workflow OTP.
   */
  async registerSubscriber(
    publicSlug: string,
    dto: RegisterPopulationSubscriberDto,
  ) {
    const program = await this.prisma.populationProgram.findUnique({
      where: {
        publicSlug,
      },
      select: {
        id: true,
        status: true,
        registrationEnabled: true,
        smsEnabled: true,
        emailEnabled: true,
        consentVersion: true,
        consentTextFR: true,
        consentTextEN: true,
        privacyTextFR: true,
        privacyTextEN: true,

        rueFacilityProfile: {
          select: {
            assessmentStatus: true,
            populationEnabled: true,
          },
        },
      },
    });

    if (
      !program ||
      program.status !== PopulationProgramStatus.ACTIVE ||
      program.rueFacilityProfile.assessmentStatus !==
        RueAssessmentStatus.CONFIRMED_SUBJECT ||
      !program.rueFacilityProfile.populationEnabled
    ) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    if (!program.registrationEnabled) {
      throw new BadRequestException(
        'Les inscriptions à ce programme sont actuellement fermées',
      );
    }

    const phone = dto.phone?.trim() || null;
    const phoneCanonical = phone ? this.normalizePopulationPhone(phone) : null;
    const email = dto.email?.trim() || null;
    const emailCanonical = email?.toLowerCase() || null;
    const smsGloballySuppressed = phoneCanonical
      ? await this.isSmsGloballySuppressed(phoneCanonical)
      : false;

    if (!phone && !email) {
      throw new BadRequestException(
        'Un numéro de téléphone ou une adresse courriel est requis',
      );
    }

    if (phone && !program.smsEnabled) {
      throw new BadRequestException(
        'Les inscriptions par SMS ne sont pas disponibles pour ce programme',
      );
    }

    if (phone && dto.smsConsent !== true) {
      throw new BadRequestException('Un consentement SMS explicite est requis');
    }

    if (email && !program.emailEnabled) {
      throw new BadRequestException(
        'Les inscriptions par courriel ne sont pas disponibles pour ce programme',
      );
    }

    if (
      !program.consentVersion ||
      dto.consentVersion !== program.consentVersion
    ) {
      throw new BadRequestException(
        'La version du consentement n’est plus valide',
      );
    }
    const consentVersion = program.consentVersion;

    if (smsGloballySuppressed && !email) {
      throw new BadRequestException(
        'Le canal SMS n’est pas disponible; une adresse courriel est requise',
      );
    }

    const requestedChannel =
      phone && program.smsEnabled && !smsGloballySuppressed
        ? PopulationVerificationChannel.SMS
        : PopulationVerificationChannel.EMAIL;
    // The scoped commissioning exception only waives the production SMS
    // qualification; OTP secrets, canonical scope and provider policy remain required.
    const otpProgram =
      process.env.POPULATION_CONTROLLED_OTP_ENABLED === 'true'
        ? await this.prisma.populationProgram.findUnique({
            where: { id: program.id },
            select: {
              deliveryMode: true,
              governanceMode: true,
              rueFacilityProfile: {
                select: { building: { select: { organizationId: true } } },
              },
            },
          })
        : null;
    const otpOrganizationId =
      otpProgram?.rueFacilityProfile.building.organizationId;
    const otpDemo = otpOrganizationId
      ? await this.prisma.demoEnvironment.findUnique({
          where: { organizationId: otpOrganizationId },
        })
      : null;
    const scopedOtp =
      otpProgram?.deliveryMode === 'SANDBOX' &&
      otpProgram.governanceMode === 'DUAL_CONTROL' &&
      otpDemo?.status === 'ACTIVE' &&
      otpDemo.communicationMode === 'SIMULATE' &&
      otpDemo.externalProvidersDisabled &&
      controlledOtpAllowed(process.env, {
        organizationId: otpOrganizationId!,
        programId: program.id,
        channel: requestedChannel,
        recipient:
          requestedChannel === PopulationVerificationChannel.SMS
            ? phoneCanonical!
            : emailCanonical!,
      });
    if (scopedOtp && requestedChannel === PopulationVerificationChannel.SMS)
      this.readiness.assertOtpReady();
    else this.readiness.assertVerificationChannelReady(requestedChannel);
    const now = new Date();
    const verificationExpiresAt = new Date(
      now.getTime() + POPULATION_ACCESS_REQUEST_TTL_MS,
    );
    const submittedAt = new Date();
    const programConsentText =
      dto.preferredLanguage === PopulationPreferredLanguage.EN
        ? program.consentTextEN || program.consentTextFR
        : program.consentTextFR;
    const programPrivacyText =
      dto.preferredLanguage === PopulationPreferredLanguage.EN
        ? program.privacyTextEN || program.privacyTextFR
        : program.privacyTextFR;

    const verificationCode = this.generateVerificationCode();
    const verificationCodeHash = this.hashVerificationCode(verificationCode);
    const tokenKey = this.getPopulationAccessRequestTokenKey();
    const decoy = {
      subscriberId: randomUUID(),
      verificationId: randomUUID(),
      channel: requestedChannel,
      destination: null as string | null,
      preferredLanguage: dto.preferredLanguage,
      purpose: 'VERIFICATION' as const,
    };

    const outcome = await this.prisma.$transaction(async (tx) => {
      const lockKeys = [
        emailCanonical
          ? populationIdentityLockKey({
              programId: program.id,
              identityType: 'EMAIL',
              canonicalIdentity: emailCanonical,
            })
          : null,
        phoneCanonical
          ? populationIdentityLockKey({
              programId: program.id,
              identityType: 'PHONE',
              canonicalIdentity: phoneCanonical,
            })
          : null,
      ]
        .filter((value): value is string => Boolean(value))
        .sort();
      for (const lockKey of lockKeys) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
      }

      const currentStatuses = [
        PopulationSubscriberStatus.PENDING_VERIFICATION,
        PopulationSubscriberStatus.ACTIVE,
        PopulationSubscriberStatus.SUSPENDED,
      ];
      const possible = await tx.populationSubscriber.findMany({
        where: { programId: program.id, status: { in: currentStatuses } },
        select: {
          id: true,
          status: true,
          phone: true,
          phoneCanonical: true,
          email: true,
          emailCanonical: true,
          preferredLanguage: true,
          smsEnabled: true,
          emailEnabled: true,
          createdAt: true,
        },
      });
      const matching = possible.filter((candidate) => {
        const candidateEmail =
          candidate.emailCanonical ?? candidate.email?.trim().toLowerCase();
        const candidatePhone =
          candidate.phoneCanonical ??
          this.tryNormalizeLegacyPopulationPhone(candidate.phone);
        return Boolean(
          (emailCanonical && candidateEmail === emailCanonical) ||
          (phoneCanonical && candidatePhone === phoneCanonical),
        );
      });

      const stalePendingIds = matching
        .filter(
          (candidate) =>
            candidate.status ===
              PopulationSubscriberStatus.PENDING_VERIFICATION &&
            now.getTime() - candidate.createdAt.getTime() >=
              POPULATION_PENDING_IDENTITY_TTL_MS,
        )
        .map((candidate) => candidate.id);
      if (stalePendingIds.length) {
        await tx.populationSubscriber.updateMany({
          where: {
            id: { in: stalePendingIds },
            status: PopulationSubscriberStatus.PENDING_VERIFICATION,
          },
          data: { status: PopulationSubscriberStatus.ABANDONED },
        });
      }
      const current = matching.filter(
        (candidate) => !stalePendingIds.includes(candidate.id),
      );
      if (current.length > 1) return decoy;

      let subscriber = current[0];
      if (subscriber?.status === PopulationSubscriberStatus.SUSPENDED) {
        return decoy;
      }
      if (!subscriber) {
        subscriber = await tx.populationSubscriber.create({
          data: {
            programId: program.id,
            phone,
            phoneCanonical,
            email,
            emailCanonical,
            identityAuthorityAt: now,
            preferredLanguage: dto.preferredLanguage,
            status: PopulationSubscriberStatus.PENDING_VERIFICATION,
          },
          select: {
            id: true,
            status: true,
            phone: true,
            phoneCanonical: true,
            email: true,
            emailCanonical: true,
            preferredLanguage: true,
            smsEnabled: true,
            emailEnabled: true,
            createdAt: true,
          },
        });
        if (phone) {
          await tx.populationSmsConsentEvidence.create({
            data: {
              programId: program.id,
              subscriberId: subscriber.id,
              consentVersion,
              language: dto.preferredLanguage,
              disclosureSnapshot: buildPopulationSmsConsentSnapshot({
                language: dto.preferredLanguage,
                programConsentText,
                programPrivacyText,
              }),
              source: POPULATION_SMS_CONSENT_SOURCE,
              surface: POPULATION_SMS_CONSENT_SURFACE,
              smsEnabled: !smsGloballySuppressed,
              emailEnabled: Boolean(email),
              submittedAt,
            },
          });
        }
      }

      const channel =
        subscriber.status === PopulationSubscriberStatus.ACTIVE
          ? requestedChannel === PopulationVerificationChannel.SMS &&
            subscriber.smsEnabled &&
            !smsGloballySuppressed
            ? PopulationVerificationChannel.SMS
            : subscriber.emailEnabled && subscriber.email
              ? PopulationVerificationChannel.EMAIL
              : null
          : requestedChannel;
      const destination =
        channel === PopulationVerificationChannel.SMS
          ? this.smsDestination(subscriber)
          : channel === PopulationVerificationChannel.EMAIL
            ? (subscriber.emailCanonical ?? subscriber.email)
            : null;
      if (!channel || !destination) return decoy;

      const latest = await tx.populationVerification.findFirst({
        where: { subscriberId: subscriber.id, channel },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          createdAt: true,
          expiresAt: true,
          verifiedAt: true,
        },
      });
      const recentCount = await tx.populationVerification.count({
        where: {
          subscriberId: subscriber.id,
          channel,
          createdAt: { gte: new Date(now.getTime() - 60 * 60 * 1000) },
        },
      });
      if (
        (latest && now.getTime() - latest.createdAt.getTime() < 60 * 1000) ||
        recentCount >= 5
      ) {
        if (
          latest &&
          !latest.verifiedAt &&
          latest.expiresAt.getTime() > now.getTime()
        ) {
          return {
            subscriberId: subscriber.id,
            verificationId: latest.id,
            channel,
            destination: null,
            preferredLanguage: subscriber.preferredLanguage,
            purpose:
              subscriber.status === PopulationSubscriberStatus.ACTIVE
                ? ('ACCESS' as const)
                : ('VERIFICATION' as const),
          };
        }
        return decoy;
      }
      await assertVerificationBudget(tx, subscriber.id);
      const verification = await tx.populationVerification.create({
        data: {
          subscriberId: subscriber.id,
          channel,
          codeHash: verificationCodeHash,
          expiresAt: verificationExpiresAt,
          maxAttempts: 5,
        },
        select: { id: true },
      });
      return {
        subscriberId: subscriber.id,
        verificationId: verification.id,
        channel,
        destination,
        preferredLanguage: subscriber.preferredLanguage,
        purpose:
          subscriber.status === PopulationSubscriberStatus.ACTIVE
            ? ('ACCESS' as const)
            : ('VERIFICATION' as const),
      };
    });

    if (outcome.destination) {
      await this.sendSubscriberOtp({
        programId: program.id,
        channel: outcome.channel,
        destination: outcome.destination,
        code: verificationCode,
        preferredLanguage: outcome.preferredLanguage,
        purpose: outcome.purpose,
      });
    }
    const expiresAt = verificationExpiresAt.getTime();
    return {
      ...this.accessRequestResponse(),
      accessRequestToken: this.createPopulationAccessRequestToken(
        {
          purpose: POPULATION_ACCESS_REQUEST_PURPOSE,
          programId: program.id,
          subscriberId: outcome.subscriberId,
          verificationId: outcome.verificationId,
          channel: outcome.channel,
          iat: now.getTime(),
          exp: expiresAt,
          jti: randomUUID(),
        },
        tokenKey,
      ),
      expiresAt: verificationExpiresAt.toISOString(),
    };
  }

  /**
   * Génère un nouveau code OTP pour une inscription en attente.
   *
   * Protections V1 :
   * - minimum 60 secondes entre deux codes;
   * - maximum 5 codes sur une période glissante de 60 minutes;
   * - expiration après 10 minutes;
   * - le workflow de vérification n'accepte que le code le plus récent
   *   du canal demandé.
   */
  async resendVerification(
    publicSlug: string,
    subscriberId: string,
    dto: ResendPopulationVerificationDto,
  ) {
    this.readiness.assertVerificationChannelReady(dto.channel);
    const program = await this.prisma.populationProgram.findUnique({
      where: {
        publicSlug,
      },
      select: {
        id: true,
        status: true,
        smsEnabled: true,
        emailEnabled: true,

        rueFacilityProfile: {
          select: {
            assessmentStatus: true,
            populationEnabled: true,
          },
        },
      },
    });

    if (
      !program ||
      program.status !== PopulationProgramStatus.ACTIVE ||
      program.rueFacilityProfile.assessmentStatus !==
        RueAssessmentStatus.CONFIRMED_SUBJECT ||
      !program.rueFacilityProfile.populationEnabled
    ) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    const subscriber = await this.prisma.populationSubscriber.findFirst({
      where: {
        id: subscriberId,
        programId: program.id,
      },
      select: {
        id: true,
        status: true,
        phone: true,
        phoneCanonical: true,
        email: true,
        preferredLanguage: true,
        smsEnabled: true,
        emailEnabled: true,
      },
    });

    if (!subscriber) {
      throw new NotFoundException('Inscription introuvable');
    }

    if (
      dto.channel === PopulationVerificationChannel.SMS &&
      subscriber.phoneCanonical &&
      (await this.isSmsGloballySuppressed(subscriber.phoneCanonical))
    ) {
      throw new BadRequestException(
        'Le canal SMS n’est pas disponible; utilisez le canal courriel',
      );
    }

    if (subscriber.status === PopulationSubscriberStatus.ACTIVE) {
      // Existing verified identity is required before activating its second channel.
      if (!dto.accessToken)
        throw new BadRequestException('Jeton d’accès requis');
      this.verifySubscriberAccessToken(
        dto.accessToken,
        subscriberId,
        program.id,
      );
      const enabled =
        dto.channel === PopulationVerificationChannel.SMS
          ? subscriber.smsEnabled
          : subscriber.emailEnabled;
      if (enabled) throw new BadRequestException('Ce canal est déjà activé');
    } else if (
      subscriber.status !== PopulationSubscriberStatus.PENDING_VERIFICATION
    ) {
      throw new BadRequestException(
        'Cette inscription n’est pas en attente de vérification',
      );
    }

    if (
      dto.channel === PopulationVerificationChannel.SMS &&
      (!this.smsDestination(subscriber) || !program.smsEnabled)
    ) {
      throw new BadRequestException(
        'La vérification SMS n’est pas disponible pour cette inscription',
      );
    }

    if (
      dto.channel === PopulationVerificationChannel.EMAIL &&
      (!subscriber.email || !program.emailEnabled)
    ) {
      throw new BadRequestException(
        'La vérification par courriel n’est pas disponible pour cette inscription',
      );
    }

    const latestVerification =
      await this.prisma.populationVerification.findFirst({
        where: {
          subscriberId,
          channel: dto.channel,
        },
        orderBy: {
          createdAt: 'desc',
        },
        select: {
          createdAt: true,
        },
      });

    const now = new Date();

    if (
      latestVerification &&
      now.getTime() - latestVerification.createdAt.getTime() < 60 * 1000
    ) {
      throw new BadRequestException(
        'Veuillez attendre avant de demander un nouveau code',
      );
    }

    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    const recentVerificationCount =
      await this.prisma.populationVerification.count({
        where: {
          subscriberId,
          channel: dto.channel,
          createdAt: {
            gte: oneHourAgo,
          },
        },
      });

    if (recentVerificationCount >= 5) {
      throw new BadRequestException(
        'Trop de codes de vérification ont été demandés. Veuillez réessayer plus tard',
      );
    }

    const verificationCode = this.generateVerificationCode();

    const verificationExpiresAt = new Date(now.getTime() + 10 * 60 * 1000);

    await assertVerificationBudget(this.prisma, subscriberId);
    await this.prisma.populationVerification.create({
      data: {
        subscriberId,
        channel: dto.channel,
        codeHash: this.hashVerificationCode(verificationCode),
        expiresAt: verificationExpiresAt,
        maxAttempts: 5,
      },
    });

    const deliveryStatus = await this.sendSubscriberOtp({
      programId: program.id,
      channel: dto.channel,
      destination:
        dto.channel === PopulationVerificationChannel.SMS
          ? this.smsDestination(subscriber)!
          : subscriber.email!,
      code: verificationCode,
      preferredLanguage: subscriber.preferredLanguage,
      purpose: 'VERIFICATION',
    });

    return {
      verificationRequired: true,
      verificationChannel: dto.channel,
      verificationExpiresAt,

      deliveryStatus,
    };
  }

  async requestSubscriberAccess(
    publicSlug: string,
    subscriberId: string,
    dto: ResendPopulationVerificationDto,
  ) {
    this.readiness.assertAccessRecoveryReady();
    this.readiness.assertVerificationChannelReady(dto.channel);
    const genericResponse = this.accessRequestResponse();
    const program = await this.prisma.populationProgram.findUnique({
      where: { publicSlug },
      select: {
        id: true,
        status: true,
        smsEnabled: true,
        emailEnabled: true,
        rueFacilityProfile: {
          select: {
            assessmentStatus: true,
            populationEnabled: true,
          },
        },
      },
    });

    if (
      !program ||
      program.status !== PopulationProgramStatus.ACTIVE ||
      program.rueFacilityProfile.assessmentStatus !==
        RueAssessmentStatus.CONFIRMED_SUBJECT ||
      !program.rueFacilityProfile.populationEnabled
    ) {
      return genericResponse;
    }

    const subscriber = await this.prisma.populationSubscriber.findFirst({
      where: {
        id: subscriberId,
        programId: program.id,
        status: PopulationSubscriberStatus.ACTIVE,
      },
      select: {
        id: true,
        phone: true,
        phoneCanonical: true,
        email: true,
        smsEnabled: true,
        emailEnabled: true,
        preferredLanguage: true,
      },
    });

    const destination =
      dto.channel === PopulationVerificationChannel.SMS
        ? subscriber?.smsEnabled && program.smsEnabled
          ? this.smsDestination(subscriber)
          : null
        : subscriber?.emailEnabled && program.emailEnabled
          ? subscriber.email
          : null;

    if (!subscriber || !destination) {
      return genericResponse;
    }

    const latestVerification =
      await this.prisma.populationVerification.findFirst({
        where: {
          subscriberId: subscriber.id,
          channel: dto.channel,
        },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
    const now = new Date();

    if (
      latestVerification &&
      now.getTime() - latestVerification.createdAt.getTime() < 60 * 1000
    ) {
      return genericResponse;
    }

    const recentVerificationCount =
      await this.prisma.populationVerification.count({
        where: {
          subscriberId: subscriber.id,
          channel: dto.channel,
          createdAt: {
            gte: new Date(now.getTime() - 60 * 60 * 1000),
          },
        },
      });

    if (recentVerificationCount >= 5) {
      return genericResponse;
    }

    const verificationCode = this.generateVerificationCode();
    await assertVerificationBudget(this.prisma, subscriber.id);
    await this.prisma.populationVerification.create({
      data: {
        subscriberId: subscriber.id,
        channel: dto.channel,
        codeHash: this.hashVerificationCode(verificationCode),
        expiresAt: new Date(now.getTime() + 10 * 60 * 1000),
        maxAttempts: 5,
      },
    });

    await this.sendSubscriberOtp({
      programId: program.id,
      channel: dto.channel,
      destination,
      code: verificationCode,
      preferredLanguage: subscriber.preferredLanguage,
      purpose: 'ACCESS',
    });

    return genericResponse;
  }

  async requestSubscriberAccessByDestination(
    publicSlug: string,
    dto: RequestPopulationAccessByDestinationDto,
  ) {
    this.readiness.assertAccessRecoveryReady();
    this.readiness.assertVerificationChannelReady(dto.channel);
    const key = this.getPopulationAccessRequestTokenKey();
    const now = Date.now();
    const verificationCode = this.generateVerificationCode();
    // This work is intentionally performed for real and decoy requests.
    const verificationCodeHash = this.hashVerificationCode(verificationCode);
    let programId: string = randomUUID();
    let subscriberId: string = randomUUID();
    let verificationId: string = randomUUID();

    const program = await this.prisma.populationProgram.findUnique({
      where: { publicSlug },
      select: {
        id: true,
        status: true,
        smsEnabled: true,
        emailEnabled: true,
        rueFacilityProfile: {
          select: { assessmentStatus: true, populationEnabled: true },
        },
      },
    });
    const operational = Boolean(
      program &&
      program.status === PopulationProgramStatus.ACTIVE &&
      program.rueFacilityProfile.assessmentStatus ===
        RueAssessmentStatus.CONFIRMED_SUBJECT &&
      program.rueFacilityProfile.populationEnabled,
    );
    const destination =
      dto.channel === PopulationVerificationChannel.EMAIL
        ? dto.destination.trim().toLowerCase()
        : dto.destination.trim();
    const canonicalDestination =
      dto.channel === PopulationVerificationChannel.SMS && destination
        ? this.normalizePopulationPhone(destination)
        : null;

    if (operational && destination) {
      const channelAvailable =
        dto.channel === PopulationVerificationChannel.SMS
          ? program!.smsEnabled
          : program!.emailEnabled;
      if (channelAvailable) {
        const candidates =
          dto.channel === PopulationVerificationChannel.SMS
            ? (
                await this.prisma.populationSubscriber.findMany({
                  where: {
                    programId: program!.id,
                    status: PopulationSubscriberStatus.ACTIVE,
                    smsEnabled: true,
                    OR: [
                      { phoneCanonical: canonicalDestination! },
                      { phoneCanonical: null, phone: { not: null } },
                    ],
                  },
                  select: {
                    id: true,
                    phone: true,
                    phoneCanonical: true,
                    email: true,
                    preferredLanguage: true,
                  },
                })
              ).filter(
                (candidate) =>
                  candidate.phoneCanonical === canonicalDestination ||
                  (candidate.phoneCanonical == null &&
                    this.tryNormalizeLegacyPopulationPhone(candidate.phone) ===
                      canonicalDestination),
              )
            : await this.prisma.populationSubscriber.findMany({
                where: {
                  programId: program!.id,
                  status: PopulationSubscriberStatus.ACTIVE,
                  email: destination,
                  emailEnabled: true,
                },
                select: {
                  id: true,
                  phone: true,
                  phoneCanonical: true,
                  email: true,
                  preferredLanguage: true,
                },
                take: 2,
              });

        if (candidates.length === 1) {
          const subscriber = candidates[0];
          const latest = await this.prisma.populationVerification.findFirst({
            where: { subscriberId: subscriber.id, channel: dto.channel },
            orderBy: { createdAt: 'desc' },
            select: { createdAt: true },
          });
          const recentCount = await this.prisma.populationVerification.count({
            where: {
              subscriberId: subscriber.id,
              channel: dto.channel,
              createdAt: { gte: new Date(now - 60 * 60 * 1000) },
            },
          });
          if (
            (!latest || now - latest.createdAt.getTime() >= 60 * 1000) &&
            recentCount < 5
          ) {
            const verification =
              await this.prisma.populationVerification.create({
                data: {
                  subscriberId: subscriber.id,
                  channel: dto.channel,
                  codeHash: verificationCodeHash,
                  expiresAt: new Date(now + POPULATION_ACCESS_REQUEST_TTL_MS),
                  maxAttempts: 5,
                },
                select: { id: true },
              });
            programId = program!.id;
            subscriberId = subscriber.id;
            verificationId = verification.id;
            await this.sendSubscriberOtp({
              programId: program!.id,
              channel: dto.channel,
              destination:
                dto.channel === PopulationVerificationChannel.SMS
                  ? this.smsDestination(subscriber)!
                  : subscriber.email!,
              code: verificationCode,
              preferredLanguage: subscriber.preferredLanguage,
              purpose: 'ACCESS',
            });
          }
        }
      }
    }

    const expiresAt = now + POPULATION_ACCESS_REQUEST_TTL_MS;
    const accessRequestToken = this.createPopulationAccessRequestToken(
      {
        purpose: POPULATION_ACCESS_REQUEST_PURPOSE,
        programId,
        subscriberId,
        verificationId,
        channel: dto.channel,
        iat: now,
        exp: expiresAt,
        jti: randomUUID(),
      },
      key,
    );
    return {
      ...this.accessRequestResponse(),
      accessRequestToken,
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }

  async verifySubscriberAccessRequest(
    publicSlug: string,
    dto: VerifyPopulationAccessRequestDto,
  ) {
    this.readiness.assertAccessRecoveryReady();
    const invalid = () =>
      new BadRequestException('Code d’accès invalide ou expiré');
    const payload = this.verifyPopulationAccessRequestToken(
      dto.accessRequestToken,
    );
    const program = await this.prisma.populationProgram.findUnique({
      where: { publicSlug },
      select: { id: true, consentVersion: true },
    });
    if (!program || program.id !== payload.programId) throw invalid();

    const verification = await this.prisma.populationVerification.findFirst({
      where: {
        id: payload.verificationId,
        subscriberId: payload.subscriberId,
        channel: payload.channel,
        verifiedAt: null,
      },
      include: {
        subscriber: {
          select: {
            id: true,
            programId: true,
            status: true,
            smsEnabled: true,
            emailEnabled: true,
            verifiedAt: true,
          },
        },
      },
    });
    if (
      !verification ||
      verification.subscriber.programId !== program.id ||
      (verification.subscriber.status !== PopulationSubscriberStatus.ACTIVE &&
        verification.subscriber.status !==
          PopulationSubscriberStatus.PENDING_VERIFICATION) ||
      verification.expiresAt.getTime() <= Date.now() ||
      verification.attemptCount >= verification.maxAttempts
    ) {
      throw invalid();
    }
    if (!this.verificationCodeMatches(dto.code, verification.codeHash)) {
      await this.prisma.populationVerification.updateMany({
        where: {
          id: verification.id,
          verifiedAt: null,
          attemptCount: { lt: verification.maxAttempts },
        },
        data: { attemptCount: { increment: 1 } },
      });
      throw invalid();
    }
    const verifiedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.populationVerification.updateMany({
        where: {
          id: verification.id,
          verifiedAt: null,
          attemptCount: { lt: verification.maxAttempts },
          expiresAt: { gt: verifiedAt },
        },
        data: { verifiedAt },
      });
      if (consumed.count !== 1) throw invalid();

      if (
        verification.subscriber.status ===
        PopulationSubscriberStatus.PENDING_VERIFICATION
      ) {
        if (!program.consentVersion) throw invalid();
        const smsEnabled =
          verification.subscriber.smsEnabled ||
          verification.channel === PopulationVerificationChannel.SMS;
        const emailEnabled =
          verification.subscriber.emailEnabled ||
          verification.channel === PopulationVerificationChannel.EMAIL;
        await tx.populationSubscriber.update({
          where: { id: verification.subscriber.id },
          data: {
            status: PopulationSubscriberStatus.ACTIVE,
            verifiedAt: verification.subscriber.verifiedAt ?? verifiedAt,
            smsEnabled,
            emailEnabled,
          },
        });
        if (verification.channel === PopulationVerificationChannel.SMS) {
          await tx.populationSmsConsentEvidence.updateMany({
            where: {
              subscriberId: verification.subscriber.id,
              programId: program.id,
              consentVersion: program.consentVersion,
              verifiedAt: null,
            },
            data: { verifiedAt },
          });
        }
        await tx.populationConsentEvent.createMany({
          data: [
            {
              programId: program.id,
              subscriberId: verification.subscriber.id,
              type: PopulationConsentEventType.SUBSCRIBED,
              consentVersion: program.consentVersion,
              smsEnabled,
              emailEnabled,
              source: 'PUBLIC_PORTAL',
              occurredAt: verifiedAt,
            },
            {
              programId: program.id,
              subscriberId: verification.subscriber.id,
              type: PopulationConsentEventType.VERIFIED,
              consentVersion: program.consentVersion,
              smsEnabled,
              emailEnabled,
              source: 'PUBLIC_PORTAL',
              occurredAt: verifiedAt,
            },
          ],
        });
      }
    });

    return {
      verified: true,
      subscriberId: verification.subscriber.id,
      accessToken: this.createSubscriberAccessToken(
        verification.subscriber.id,
        program.id,
      ),
      accessTokenExpiresInSeconds: 30 * 60,
    };
  }

  async verifySubscriberAccess(
    publicSlug: string,
    subscriberId: string,
    dto: VerifyPopulationSubscriberDto,
  ) {
    this.readiness.assertAccessReady();
    this.readiness.assertOtpReady();
    const invalidAccess = () =>
      new BadRequestException('Code d’accès invalide ou expiré');
    const program = await this.prisma.populationProgram.findUnique({
      where: { publicSlug },
      select: { id: true },
    });

    if (!program) {
      throw invalidAccess();
    }

    const subscriber = await this.prisma.populationSubscriber.findFirst({
      where: {
        id: subscriberId,
        programId: program.id,
        status: PopulationSubscriberStatus.ACTIVE,
      },
      select: {
        id: true,
        smsEnabled: true,
        emailEnabled: true,
      },
    });

    const channelEnabled =
      dto.channel === PopulationVerificationChannel.SMS
        ? subscriber?.smsEnabled
        : subscriber?.emailEnabled;

    if (!subscriber || !channelEnabled) {
      throw invalidAccess();
    }

    const verification = await this.prisma.populationVerification.findFirst({
      where: {
        subscriberId: subscriber.id,
        channel: dto.channel,
        verifiedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (
      !verification ||
      verification.expiresAt.getTime() <= Date.now() ||
      verification.attemptCount >= verification.maxAttempts
    ) {
      throw invalidAccess();
    }

    if (!this.verificationCodeMatches(dto.code, verification.codeHash)) {
      await this.prisma.populationVerification.update({
        where: { id: verification.id },
        data: { attemptCount: { increment: 1 } },
      });
      throw invalidAccess();
    }

    const consumed = await this.prisma.populationVerification.updateMany({
      where: {
        id: verification.id,
        verifiedAt: null,
        attemptCount: { lt: verification.maxAttempts },
      },
      data: { verifiedAt: new Date() },
    });

    if (consumed.count !== 1) {
      throw invalidAccess();
    }

    return {
      verified: true,
      accessToken: this.createSubscriberAccessToken(subscriber.id, program.id),
      accessTokenExpiresInSeconds: 30 * 60,
    };
  }

  /**
   * Vérifie le code OTP d'un abonnement public.
   */
  async verifySubscriber(
    publicSlug: string,
    subscriberId: string,
    dto: VerifyPopulationSubscriberDto,
  ) {
    // Must run before a valid OTP can irreversibly activate the subscriber.
    this.readiness.assertAccessReady();
    this.readiness.assertOtpReady();
    const program = await this.prisma.populationProgram.findUnique({
      where: {
        publicSlug,
      },
      select: {
        id: true,
        status: true,
        consentVersion: true,

        rueFacilityProfile: {
          select: {
            assessmentStatus: true,
            populationEnabled: true,
          },
        },
      },
    });

    if (
      !program ||
      program.status !== PopulationProgramStatus.ACTIVE ||
      program.rueFacilityProfile.assessmentStatus !==
        RueAssessmentStatus.CONFIRMED_SUBJECT ||
      !program.rueFacilityProfile.populationEnabled
    ) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    const subscriber = await this.prisma.populationSubscriber.findFirst({
      where: {
        id: subscriberId,
        programId: program.id,
      },
    });

    if (!subscriber) {
      throw new NotFoundException('Inscription introuvable');
    }

    if (
      dto.channel === PopulationVerificationChannel.SMS &&
      subscriber.phoneCanonical &&
      (await this.isSmsGloballySuppressed(subscriber.phoneCanonical))
    ) {
      throw new BadRequestException(
        'Le canal SMS n’est pas disponible; utilisez le canal courriel',
      );
    }

    const isInitialVerification =
      subscriber.status === PopulationSubscriberStatus.PENDING_VERIFICATION;

    const isAdditionalChannelVerification =
      subscriber.status === PopulationSubscriberStatus.ACTIVE &&
      ((dto.channel === PopulationVerificationChannel.SMS &&
        !subscriber.smsEnabled &&
        Boolean(subscriber.phone)) ||
        (dto.channel === PopulationVerificationChannel.EMAIL &&
          !subscriber.emailEnabled &&
          Boolean(subscriber.email)));

    const isAlreadyVerifiedChannel =
      subscriber.status === PopulationSubscriberStatus.ACTIVE &&
      ((dto.channel === PopulationVerificationChannel.SMS &&
        subscriber.smsEnabled) ||
        (dto.channel === PopulationVerificationChannel.EMAIL &&
          subscriber.emailEnabled));

    if (isAlreadyVerifiedChannel) {
      throw new BadRequestException(
        'Ce canal est déjà vérifié; demandez un nouveau code d’accès',
      );
    }

    if (!isInitialVerification && !isAdditionalChannelVerification) {
      throw new BadRequestException('Ce canal ne peut pas être vérifié');
    }

    const verification = await this.prisma.populationVerification.findFirst({
      where: {
        subscriberId,
        channel: dto.channel,
        verifiedAt: null,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (!verification) {
      throw new BadRequestException('Aucune vérification active trouvée');
    }

    if (verification.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('Le code de vérification est expiré');
    }

    if (verification.attemptCount >= verification.maxAttempts) {
      throw new BadRequestException(
        'Le nombre maximal de tentatives est atteint',
      );
    }

    const codeMatches = this.verificationCodeMatches(
      dto.code,
      verification.codeHash,
    );

    if (!codeMatches) {
      await this.prisma.populationVerification.update({
        where: {
          id: verification.id,
        },
        data: {
          attemptCount: {
            increment: 1,
          },
        },
      });

      throw new BadRequestException('Code de vérification invalide');
    }

    if (!program.consentVersion) {
      throw new BadRequestException(
        'La version du consentement du programme est invalide',
      );
    }

    const consentVersion = program.consentVersion;
    const verifiedAt = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.populationVerification.update({
        where: {
          id: verification.id,
        },
        data: {
          verifiedAt,
        },
      });

      await tx.populationSubscriber.update({
        where: {
          id: subscriber.id,
        },
        data: {
          status: PopulationSubscriberStatus.ACTIVE,

          verifiedAt: subscriber.verifiedAt ?? verifiedAt,

          smsEnabled:
            subscriber.smsEnabled ||
            dto.channel === PopulationVerificationChannel.SMS,

          emailEnabled:
            subscriber.emailEnabled ||
            dto.channel === PopulationVerificationChannel.EMAIL,
        },
      });

      if (dto.channel === PopulationVerificationChannel.SMS) {
        await tx.populationSmsConsentEvidence.updateMany({
          where: {
            subscriberId: subscriber.id,
            programId: program.id,
            consentVersion,
            verifiedAt: null,
          },
          data: { verifiedAt },
        });
      }

      await tx.populationConsentEvent.create({
        data: {
          programId: program.id,
          subscriberId: subscriber.id,
          type: isInitialVerification
            ? PopulationConsentEventType.SUBSCRIBED
            : PopulationConsentEventType.CONSENT_UPDATED,
          consentVersion,

          smsEnabled:
            subscriber.smsEnabled ||
            dto.channel === PopulationVerificationChannel.SMS,

          emailEnabled:
            subscriber.emailEnabled ||
            dto.channel === PopulationVerificationChannel.EMAIL,

          source: 'PUBLIC_PORTAL',
          occurredAt: verifiedAt,
        },
      });

      await tx.populationConsentEvent.create({
        data: {
          programId: program.id,
          subscriberId: subscriber.id,
          type: PopulationConsentEventType.VERIFIED,
          consentVersion,

          smsEnabled:
            subscriber.smsEnabled ||
            dto.channel === PopulationVerificationChannel.SMS,

          emailEnabled:
            subscriber.emailEnabled ||
            dto.channel === PopulationVerificationChannel.EMAIL,

          source: 'PUBLIC_PORTAL',
          occurredAt: verifiedAt,
        },
      });
    });

    return {
      verified: true,
      status: PopulationSubscriberStatus.ACTIVE,
      accessToken: this.createSubscriberAccessToken(subscriber.id, program.id),
      accessTokenExpiresInSeconds: 30 * 60,
    };
  }

  /**
   * Retourne les scénarios RUE disponibles pour Sentinelle Population.
   *
   * Cette lecture est disponible dès qu'un site est confirmé assujetti
   * au RUE. Le programme Population n'a pas besoin d'être ACTIVE afin
   * de permettre sa préparation et sa validation.
   *
   * Les scénarios demeurent la propriété du profil RUE partagé et ne
   * sont jamais dupliqués dans Population.
   */
  async getAvailableScenarios(buildingId: string) {
    const profile = await this.assertPopulationEligible(buildingId);

    const scenarios = await this.prisma.rueEmergencyScenario.findMany({
      where: {
        facilityProfileId: profile.id,
        isActive: true,
      },
      orderBy: [
        {
          nameFR: 'asc',
        },
        {
          id: 'asc',
        },
      ],
      select: {
        id: true,
        nameFR: true,
        nameEN: true,
        description: true,
        type: true,
        eventType: true,
        releaseDescription: true,
        potentialEffects: true,
        impactDistanceKm: true,
        impactMethod: true,
        dispersionModelName: true,
        dispersionModelVersion: true,
        dispersionStudyTitle: true,
        dispersionStudyReference: true,
        dispersionStudyDate: true,
        toxicEndpointName: true,
        toxicEndpointConcentrationPpm: true,
        toxicEndpointAveragingTimeSeconds: true,
        windSpeedMetersPerSecond: true,
        atmosphericStabilityClass: true,
        releaseDurationSeconds: true,
        receptorHeightMeters: true,
        dispersionAssumptions: true,
        dispersionLimitations: true,
        dispersionReviewedAt: true,
        dispersionSourceFileId: true,
        dispersionSourceFile: {
          select: {
            id: true,
            name: true,
            version: true,
            visibility: true,
            status: true,
            lifecycleState: true,
            revokedAt: true,
            expiresAt: true,
            supersededEffectiveAt: true,
          },
        },
        facilitySubstance: {
          select: {
            maximumQuantityTonnes: true,
            concentrationPercent: true,
            regulatedSubstance: {
              select: {
                nameFR: true,
                nameEN: true,
                casNumber: true,
                unNumbers: true,
                hazardCategory: true,
                minimumQuantityTonnes: true,
              },
            },
          },
        },
        defaultProtectiveAction: true,
        publicInstructionFR: true,
        publicInstructionEN: true,
        validatedAt: true,

        impactZones: {
          where: {
            isActive: true,
          },
          orderBy: {
            code: 'asc',
          },
          select: {
            id: true,
            code: true,
            nameFR: true,
            nameEN: true,
            protectiveAction: true,
            instructionFR: true,
            instructionEN: true,
            validatedAt: true,
            geometry: true,
            maxDistanceKm: true,
            purpose: true,
            determinationMethod: true,
            sourceReference: true,
            approvedForAlerting: true,
            alertingApprovedAt: true,
          },
        },
      },
    });

    return {
      scenarios: scenarios.map((scenario) => ({
        id: scenario.id,
        nameFR: scenario.nameFR,
        nameEN: scenario.nameEN,
        description: scenario.description,
        type: scenario.type,
        eventType: scenario.eventType,
        releaseDescription: scenario.releaseDescription,
        potentialEffects: scenario.potentialEffects,
        impactDistanceKm: scenario.impactDistanceKm,
        impactMethod: scenario.impactMethod,
        dispersionBasis: {
          modelName: scenario.dispersionModelName,
          modelVersion: scenario.dispersionModelVersion,
          studyTitle: scenario.dispersionStudyTitle,
          studyReference: scenario.dispersionStudyReference,
          studyDate: scenario.dispersionStudyDate,
          endpointName: scenario.toxicEndpointName,
          endpointConcentrationPpm: scenario.toxicEndpointConcentrationPpm,
          endpointAveragingTimeSeconds:
            scenario.toxicEndpointAveragingTimeSeconds,
          windSpeedMetersPerSecond: scenario.windSpeedMetersPerSecond,
          atmosphericStabilityClass: scenario.atmosphericStabilityClass,
          releaseDurationSeconds: scenario.releaseDurationSeconds,
          receptorHeightMeters: scenario.receptorHeightMeters,
          assumptions: scenario.dispersionAssumptions,
          limitations: scenario.dispersionLimitations,
          reviewedAt: scenario.dispersionReviewedAt,
          sourceDocument: scenario.dispersionSourceFile
            ? {
                id: scenario.dispersionSourceFile.id,
                name: scenario.dispersionSourceFile.name,
                version: scenario.dispersionSourceFile.version,
                downloadable: this.isDispersionSourceDocumentAdmissible(
                  scenario.dispersionSourceFile,
                ),
              }
            : null,
          complete: this.getDispersionBasisMissingFields(scenario).length === 0,
          missingFields: this.getDispersionBasisMissingFields(scenario),
        },
        substance: scenario.facilitySubstance
          ? {
              nameFR: scenario.facilitySubstance.regulatedSubstance.nameFR,
              nameEN: scenario.facilitySubstance.regulatedSubstance.nameEN,
              casNumber:
                scenario.facilitySubstance.regulatedSubstance.casNumber,
              unNumbers:
                scenario.facilitySubstance.regulatedSubstance.unNumbers,
              hazardCategory:
                scenario.facilitySubstance.regulatedSubstance.hazardCategory,
              maximumQuantityTonnes:
                scenario.facilitySubstance.maximumQuantityTonnes?.toNumber() ??
                null,
              regulatoryThresholdTonnes:
                scenario.facilitySubstance.regulatedSubstance.minimumQuantityTonnes.toNumber(),
            }
          : null,
        defaultProtectiveAction: scenario.defaultProtectiveAction,
        publicInstructionFR: scenario.publicInstructionFR,
        publicInstructionEN: scenario.publicInstructionEN,
        validatedAt: scenario.validatedAt,
        liveReady:
          this.getDispersionBasisMissingFields(scenario).length === 0 &&
          Boolean(scenario.dispersionReviewedAt) &&
          scenario.impactZones.some(
            (zone) =>
              zone.approvedForAlerting &&
              zone.purpose !== RueImpactZonePurpose.MODELED_IMPACT,
          ),

        operational:
          Boolean(scenario.validatedAt) &&
          Boolean(scenario.defaultProtectiveAction) &&
          Boolean(scenario.publicInstructionFR?.trim()) &&
          scenario.impactZones.some(
            (zone) =>
              Boolean(zone.validatedAt) &&
              (Boolean(zone.geometry) || zone.maxDistanceKm != null) &&
              Boolean(zone.protectiveAction) &&
              Boolean(zone.instructionFR?.trim()),
          ),

        impactZones: scenario.impactZones.map((zone) => ({
          id: zone.id,
          code: zone.code,
          nameFR: zone.nameFR,
          nameEN: zone.nameEN,
          protectiveAction: zone.protectiveAction,
          instructionFR: zone.instructionFR,
          instructionEN: zone.instructionEN,
          validatedAt: zone.validatedAt,
          hasGeometry: Boolean(zone.geometry),
          maxDistanceKm: zone.maxDistanceKm,
          purpose: zone.purpose,
          determinationMethod: zone.determinationMethod,
          sourceReference: zone.sourceReference,
          approvedForAlerting: zone.approvedForAlerting,
          alertingApprovedAt: zone.alertingApprovedAt,
          operational:
            Boolean(zone.validatedAt) &&
            (Boolean(zone.geometry) || zone.maxDistanceKm != null) &&
            Boolean(zone.protectiveAction) &&
            Boolean(zone.instructionFR?.trim()),
        })),
      })),
    };
  }

  async updateDispersionBasis(
    buildingId: string,
    scenarioId: string,
    dto: UpdatePopulationDispersionBasisDto,
  ) {
    const profile = await this.assertPopulationEligible(buildingId);
    const scenario = await this.prisma.rueEmergencyScenario.findFirst({
      where: { id: scenarioId, facilityProfileId: profile.id, isActive: true },
      select: { id: true },
    });
    if (!scenario) throw new NotFoundException('Scenario RUE introuvable');

    return this.prisma.$transaction(async (tx) => {
      if (dto.sourceProjectFileId) {
        const now = new Date();
        const sourceDocument = await tx.projectFile.findFirst({
          where: {
            id: dto.sourceProjectFileId,
            buildingId,
            visibility: 'shared',
            status: 'valide',
            lifecycleState: 'APPROVED',
            revokedAt: null,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            AND: [
              {
                OR: [
                  { supersededEffectiveAt: null },
                  { supersededEffectiveAt: { gt: now } },
                ],
              },
            ],
          },
          select: { id: true },
        });
        if (!sourceDocument) {
          throw new BadRequestException(
            'Le document source doit être approuvé, partagé, rattaché au bâtiment et non révoqué',
          );
        }
      }

      const updated = await tx.rueEmergencyScenario.update({
        where: { id: scenario.id },
        data: {
          dispersionModelName: dto.modelName.trim(),
          dispersionModelVersion: dto.modelVersion?.trim() || null,
          dispersionStudyTitle: dto.studyTitle.trim(),
          dispersionStudyReference: dto.studyReference.trim(),
          dispersionStudyDate: new Date(dto.studyDate),
          toxicEndpointName: dto.endpointName.trim(),
          toxicEndpointConcentrationPpm: dto.endpointConcentrationPpm,
          toxicEndpointAveragingTimeSeconds: dto.endpointAveragingTimeSeconds,
          windSpeedMetersPerSecond: dto.windSpeedMetersPerSecond,
          atmosphericStabilityClass: dto.atmosphericStabilityClass.trim(),
          releaseDurationSeconds: dto.releaseDurationSeconds,
          receptorHeightMeters: dto.receptorHeightMeters,
          dispersionAssumptions: dto.assumptions.trim(),
          dispersionLimitations: dto.limitations.trim(),
          dispersionReviewedAt: null,
          ...(dto.sourceProjectFileId !== undefined
            ? { dispersionSourceFileId: dto.sourceProjectFileId }
            : {}),
          dispersionReviewedByType: null,
          dispersionReviewedById: null,
        },
      });

      await tx.rueImpactZone.updateMany({
        where: { scenarioId: scenario.id, approvedForAlerting: true },
        data: {
          approvedForAlerting: false,
          alertingApprovedAt: null,
          alertingApprovedByType: null,
          alertingApprovedById: null,
        },
      });
      return updated;
    });
  }

  async reviewDispersionBasis(
    buildingId: string,
    scenarioId: string,
    dto: ReviewPopulationDispersionBasisDto,
    actor: PopulationGovernanceActor,
  ) {
    if (!dto.confirmed) {
      throw new BadRequestException('La confirmation de revue est requise');
    }
    const profile = await this.assertPopulationEligible(buildingId);
    const scenario = await this.prisma.rueEmergencyScenario.findFirst({
      where: { id: scenarioId, facilityProfileId: profile.id, isActive: true },
      include: {
        dispersionSourceFile: {
          select: {
            visibility: true,
            status: true,
            lifecycleState: true,
            revokedAt: true,
            expiresAt: true,
            supersededEffectiveAt: true,
          },
        },
      },
    });
    if (!scenario) throw new NotFoundException('Scenario RUE introuvable');
    const missing = this.getDispersionBasisMissingFields(scenario);
    if (missing.length > 0) {
      throw new BadRequestException({
        message: 'La base scientifique est incomplete',
        missingFields: missing,
      });
    }
    return this.prisma.rueEmergencyScenario.update({
      where: { id: scenario.id },
      data: {
        dispersionReviewedAt: new Date(),
        dispersionReviewedByType: actor.type,
        dispersionReviewedById: actor.id,
      },
    });
  }

  async updateImpactZoneGovernance(
    buildingId: string,
    scenarioId: string,
    zoneId: string,
    dto: UpdatePopulationImpactZoneGovernanceDto,
  ) {
    const zone = await this.assertImpactZoneScope(
      buildingId,
      scenarioId,
      zoneId,
    );
    return this.prisma.rueImpactZone.update({
      where: { id: zone.id },
      data: {
        purpose: dto.purpose,
        determinationMethod: dto.determinationMethod?.trim() || null,
        sourceReference: dto.sourceReference?.trim() || null,
        approvedForAlerting: false,
        alertingApprovedAt: null,
        alertingApprovedByType: null,
        alertingApprovedById: null,
      },
    });
  }

  async setImpactZoneAlertingApproval(
    buildingId: string,
    scenarioId: string,
    zoneId: string,
    dto: SetPopulationImpactZoneApprovalDto,
    actor: PopulationGovernanceActor,
  ) {
    const zone = await this.assertImpactZoneScope(
      buildingId,
      scenarioId,
      zoneId,
    );
    if (!dto.approved) {
      return this.prisma.rueImpactZone.update({
        where: { id: zone.id },
        data: {
          approvedForAlerting: false,
          alertingApprovedAt: null,
          alertingApprovedByType: null,
          alertingApprovedById: null,
        },
      });
    }
    if (!zone.scenario.dispersionReviewedAt) {
      throw new BadRequestException(
        "La base scientifique doit etre revue avant d'approuver le perimetre",
      );
    }
    const missingScientificFields = this.getDispersionBasisMissingFields(
      zone.scenario,
    );
    if (missingScientificFields.length > 0) {
      throw new BadRequestException({
        message:
          "La source scientifique courante n'est plus admissible pour approuver le perimetre",
        missingFields: missingScientificFields,
      });
    }
    if (
      zone.purpose === RueImpactZonePurpose.MODELED_IMPACT ||
      !zone.validatedAt ||
      (!zone.geometry && zone.maxDistanceKm == null) ||
      !zone.protectiveAction ||
      !zone.instructionFR?.trim()
    ) {
      throw new BadRequestException(
        "La zone n'est pas admissible comme perimetre d'alerte",
      );
    }
    return this.prisma.rueImpactZone.update({
      where: { id: zone.id },
      data: {
        approvedForAlerting: true,
        alertingApprovedAt: new Date(),
        alertingApprovedByType: actor.type,
        alertingApprovedById: actor.id,
      },
    });
  }

  private getDispersionBasisMissingFields(scenario: Record<string, unknown>) {
    const missing: string[] = DISPERSION_REQUIRED_FIELDS.filter((field) => {
      const value: unknown = scenario[field];
      return value === null || value === undefined || value === '';
    });
    if (
      Object.prototype.hasOwnProperty.call(scenario, 'dispersionSourceFile') &&
      !this.isDispersionSourceDocumentAdmissible(
        scenario.dispersionSourceFile as DispersionSourceDocumentState | null,
      )
    ) {
      missing.push('dispersionSourceDocumentAdmissible');
    }
    return missing;
  }

  private isDispersionSourceDocumentAdmissible(
    source: DispersionSourceDocumentState | null | undefined,
    now = new Date(),
  ) {
    return Boolean(
      source &&
      source.visibility === 'shared' &&
      source.status === 'valide' &&
      source.lifecycleState === 'APPROVED' &&
      source.revokedAt === null &&
      (!source.expiresAt || source.expiresAt > now) &&
      (!source.supersededEffectiveAt || source.supersededEffectiveAt > now),
    );
  }

  private async assertImpactZoneScope(
    buildingId: string,
    scenarioId: string,
    zoneId: string,
  ) {
    const profile = await this.assertPopulationEligible(buildingId);
    const zone = await this.prisma.rueImpactZone.findFirst({
      where: {
        id: zoneId,
        scenarioId,
        scenario: { facilityProfileId: profile.id, isActive: true },
      },
      include: {
        scenario: {
          include: {
            dispersionSourceFile: {
              select: {
                visibility: true,
                status: true,
                lifecycleState: true,
                revokedAt: true,
                expiresAt: true,
                supersededEffectiveAt: true,
              },
            },
          },
        },
      },
    });
    if (!zone) throw new NotFoundException("Zone d'impact introuvable");
    return zone;
  }

  /**
   * Calcule le ciblage géospatial interne d'un scénario RUE.
   *
   * Cette représentation conserve les informations nécessaires
   * à la création d'un snapshot historique d'alerte.
   *
   * Elle reste strictement interne au domaine Population.
   */
  private async calculateScenarioPopulationTargeting(
    buildingId: string,
    scenarioId: string,
    selection: PopulationDirectionalPreviewQueryDto & {
      selectedSensitiveAssetIds?: string[];
    } = {},
  ) {
    const profile = await this.assertPopulationOperational(buildingId);

    const building = await this.prisma.building.findUnique({
      where: {
        id: buildingId,
      },
      select: {
        id: true,
        name: true,
        address: true,
        city: true,
        province: true,
        latitude: true,
        longitude: true,
        organizationId: true,
      },
    });

    if (!building) {
      throw new NotFoundException('Bâtiment introuvable');
    }

    const program = profile.populationProgram;

    if (!program) {
      throw new BadRequestException(
        'Le programme Sentinelle Population n’est pas actif',
      );
    }

    const scenario = await this.prisma.rueEmergencyScenario.findFirst({
      where: {
        id: scenarioId,
        facilityProfileId: profile.id,
        isActive: true,
        validatedAt: {
          not: null,
        },
      },
      select: {
        id: true,
        nameFR: true,
        nameEN: true,
        updatedAt: true,
        dispersionModelName: true,
        dispersionStudyTitle: true,
        dispersionStudyReference: true,
        dispersionStudyDate: true,
        toxicEndpointName: true,
        toxicEndpointConcentrationPpm: true,
        toxicEndpointAveragingTimeSeconds: true,
        windSpeedMetersPerSecond: true,
        impactDistanceKm: true,
        severeDistanceKm: true,
        severeEndpointName: true,
        awarenessDistanceKm: true,
        awarenessEndpointName: true,
        atmosphericStabilityClass: true,
        releaseDurationSeconds: true,
        receptorHeightMeters: true,
        dispersionAssumptions: true,
        dispersionLimitations: true,
        dispersionReviewedAt: true,
        dispersionSourceFileId: true,
        dispersionSourceFile: {
          select: {
            id: true,
            version: true,
            visibility: true,
            status: true,
            lifecycleState: true,
            revokedAt: true,
            expiresAt: true,
            supersededEffectiveAt: true,
          },
        },

        impactZones: {
          where: {
            isActive: true,
            validatedAt: {
              not: null,
            },
          },
          orderBy: {
            code: 'asc',
          },
          select: {
            id: true,
            code: true,
            nameFR: true,
            nameEN: true,
            geometry: true,
            maxDistanceKm: true,
            protectiveAction: true,
            instructionFR: true,
            instructionEN: true,
            purpose: true,
            approvedForAlerting: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!scenario) {
      throw new NotFoundException('Scénario RUE actif et validé introuvable');
    }

    if (
      program.deliveryMode === PopulationDeliveryMode.LIVE &&
      (this.getDispersionBasisMissingFields(scenario).length > 0 ||
        !scenario.dispersionReviewedAt)
    ) {
      throw new BadRequestException(
        'La base scientifique et sa source canonique doivent etre courantes et revisees avant un ciblage LIVE',
      );
    }

    const targetingZones = scenario.impactZones.filter(
      (zone) =>
        zone.purpose !== RueImpactZonePurpose.MODELED_IMPACT &&
        (zone.geometry !== null ||
          (zone.maxDistanceKm !== null && zone.maxDistanceKm > 0)) &&
        Boolean(zone.protectiveAction) &&
        Boolean(zone.instructionFR?.trim()) &&
        (program.deliveryMode !== PopulationDeliveryMode.LIVE ||
          zone.approvedForAlerting),
    );

    if (targetingZones.length === 0) {
      throw new BadRequestException(
        program.deliveryMode === PopulationDeliveryMode.LIVE
          ? "Aucune zone operationnelle approuvee n'est admissible au ciblage LIVE"
          : "Aucune zone operationnelle n'est admissible au ciblage simule",
      );
    }

    const subscribers = await this.prisma.populationSubscriber.findMany({
      where: {
        programId: program.id,
        status: PopulationSubscriberStatus.ACTIVE,
      },
      select: {
        id: true,
        latitude: true,
        longitude: true,
        phone: true,
        phoneCanonical: true,
        email: true,
        smsEnabled: true,
        emailEnabled: true,
      },
    });

    const geolocatedSubscribers = subscribers.filter(
      (
        subscriber,
      ): subscriber is typeof subscriber & {
        latitude: number;
        longitude: number;
      } =>
        subscriber.latitude !== null &&
        subscriber.longitude !== null &&
        Number.isFinite(subscriber.latitude) &&
        Number.isFinite(subscriber.longitude) &&
        subscriber.latitude >= -90 &&
        subscriber.latitude <= 90 &&
        subscriber.longitude >= -180 &&
        subscriber.longitude <= 180,
    );

    const uniqueTargetIds = new Set<string>();
    const uniqueSmsTargetIds = new Set<string>();
    const uniqueEmailTargetIds = new Set<string>();

    const surroundingAssets = await this.prisma.rueSurroundingAsset.findMany({
      where: {
        facilityProfileId: profile.id,
        isActive: true,
      },
      orderBy: [{ isSensitive: 'desc' }, { type: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        type: true,
        name: true,
        description: true,
        latitude: true,
        longitude: true,
        positionApproximate: true,
        geometry: true,
        estimatedOccupancy: true,
        isSensitive: true,
        isCritical: true,
        source: true,
        sourceReference: true,
        validatedAt: true,
        updatedAt: true,
        contacts: {
          where: { isActive: true, isEmergency: true },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            roleDescription: true,
            phone: true,
            email: true,
            isPrimary: true,
            is24x7: true,
          },
        },
      },
    });

    const targetingMode =
      selection.targetingMode ?? PopulationTargetingMode.GLOBAL;
    const propagationDirection = selection.propagationDirection ?? null;
    const includeAdjacentSectors = selection.includeAdjacentSectors !== false;

    if (
      targetingMode === PopulationTargetingMode.DIRECTIONAL &&
      !propagationDirection
    ) {
      throw new BadRequestException(
        'La direction de propagation doit être sélectionnée',
      );
    }

    if (
      targetingMode === PopulationTargetingMode.DIRECTIONAL &&
      (building.latitude === null || building.longitude === null)
    ) {
      throw new BadRequestException(
        'Les coordonnées du site sont requises pour le ciblage directionnel',
      );
    }

    const zones = targetingZones.map((zone) => {
      let targetCount = 0;
      let smsTargetCount = 0;
      let emailTargetCount = 0;

      for (const subscriber of geolocatedSubscribers) {
        let isInside = this.populationGeospatialService.isPointInsideImpactZone(
          {
            latitude: subscriber.latitude,
            longitude: subscriber.longitude,
            geometry: zone.geometry,
            maxDistanceKm: zone.maxDistanceKm,
            referenceLatitude: building.latitude,
            referenceLongitude: building.longitude,
          },
        );

        // Les géométries approuvées demeurent l'autorité scientifique.
        // Le découpage directionnel est appliqué uniquement aux zones radiales.
        if (
          isInside &&
          targetingMode === PopulationTargetingMode.DIRECTIONAL &&
          propagationDirection &&
          zone.geometry === null &&
          zone.maxDistanceKm !== null &&
          building.latitude !== null &&
          building.longitude !== null
        ) {
          isInside =
            this.populationGeospatialService.isPointInsideDirectionalSector({
              latitude: subscriber.latitude,
              longitude: subscriber.longitude,
              referenceLatitude: building.latitude,
              referenceLongitude: building.longitude,
              maxDistanceKm: zone.maxDistanceKm,
              propagationDirection,
              includeAdjacentSectors,
            });
        }

        if (!isInside) {
          continue;
        }

        targetCount += 1;
        uniqueTargetIds.add(subscriber.id);

        if (this.canReceiveSms(program, subscriber)) {
          smsTargetCount += 1;
          uniqueSmsTargetIds.add(subscriber.id);
        }

        if (this.canReceiveEmail(program, subscriber)) {
          emailTargetCount += 1;
          uniqueEmailTargetIds.add(subscriber.id);
        }
      }

      return {
        id: zone.id,
        code: zone.code,
        nameFR: zone.nameFR,
        nameEN: zone.nameEN,
        geometry: zone.geometry,
        maxDistanceKm: zone.maxDistanceKm,
        protectiveAction: zone.protectiveAction,
        instructionFR: zone.instructionFR,
        instructionEN: zone.instructionEN,
        targetCount,
        smsTargetCount,
        emailTargetCount,
      };
    });

    const requestedSensitiveAssetIds = new Set(
      selection.selectedSensitiveAssetIds ?? [],
    );
    const sensitiveAssets = surroundingAssets.map((asset) => {
      // Coordonnées saisies, sinon position approximative tirée de la
      // description (« environ 1,5 km à l'ouest ») : un établissement
      // approximatif compte dans les zones (prudence) et reste signalé
      // comme tel partout où il apparaît.
      const position = resolveAssetPosition(asset, building);
      const hasCoordinates = position !== null;
      const positionApproximate = Boolean(
        position && (position.approximate || asset.positionApproximate),
      );
      const matchingZoneIds: string[] = [];

      if (position) {
        for (const zone of targetingZones) {
          let isInside =
            this.populationGeospatialService.isPointInsideImpactZone({
              latitude: position.latitude,
              longitude: position.longitude,
              geometry: zone.geometry,
              maxDistanceKm: zone.maxDistanceKm,
              referenceLatitude: building.latitude,
              referenceLongitude: building.longitude,
            });
          if (
            isInside &&
            targetingMode === PopulationTargetingMode.DIRECTIONAL &&
            propagationDirection &&
            zone.geometry === null &&
            zone.maxDistanceKm !== null &&
            building.latitude !== null &&
            building.longitude !== null
          ) {
            isInside =
              this.populationGeospatialService.isPointInsideDirectionalSector({
                latitude: position.latitude,
                longitude: position.longitude,
                referenceLatitude: building.latitude,
                referenceLongitude: building.longitude,
                maxDistanceKm: zone.maxDistanceKm,
                propagationDirection,
                includeAdjacentSectors,
              });
          }
          if (isInside) matchingZoneIds.push(zone.id);
        }
      }

      const eligibleContacts = asset.contacts.filter((contact) =>
        Boolean(contact.phone?.trim() || contact.email?.trim()),
      );
      const geographicallyConcerned = matchingZoneIds.length > 0;
      const notificationEligible = Boolean(
        geographicallyConcerned &&
        asset.validatedAt &&
        eligibleContacts.length > 0,
      );
      return {
        id: asset.id,
        type: asset.type,
        name: asset.name,
        estimatedOccupancy: asset.estimatedOccupancy,
        isSensitive: asset.isSensitive,
        isCritical: asset.isCritical,
        source: asset.source,
        sourceReference: asset.sourceReference,
        validatedAt: asset.validatedAt,
        updatedAt: asset.updatedAt,
        hasCoordinates,
        latitude: position?.latitude ?? null,
        longitude: position?.longitude ?? null,
        positionApproximate,
        description: asset.description,
        hasGeometry: asset.geometry !== null,
        geographicallyConcerned,
        matchingZoneIds,
        notificationEligible,
        selectedForNotification:
          notificationEligible && requestedSensitiveAssetIds.has(asset.id),
        availableChannels: {
          sms: eligibleContacts.some((contact) =>
            Boolean(contact.phone?.trim()),
          ),
          email: eligibleContacts.some((contact) =>
            Boolean(contact.email?.trim()),
          ),
        },
        eligibleContacts,
      };
    });

    const selectedSensitiveAssets = sensitiveAssets.filter(
      (asset) => asset.selectedForNotification,
    );
    if (selectedSensitiveAssets.length !== requestedSensitiveAssetIds.size) {
      throw new BadRequestException(
        "Un établissement sélectionné est hors périmètre, non validé ou sans contact d'urgence admissible",
      );
    }

    const radialDistancesKm = [
      ...new Set(
        targetingZones
          .filter((zone) => zone.geometry === null)
          .map((zone) => zone.maxDistanceKm)
          .filter(
            (distance): distance is number =>
              typeof distance === 'number' &&
              Number.isFinite(distance) &&
              distance > 0,
          ),
      ),
    ].sort((left, right) => left - right);
    const outerDistanceKm = radialDistancesKm.at(-1) ?? null;
    const directionalPlanning =
      outerDistanceKm !== null &&
      building.latitude !== null &&
      building.longitude !== null
        ? {
            targetingMode,
            propagationDirection,
            windFromDirection: propagationDirection
              ? this.populationGeospatialService.oppositeDirection(
                  propagationDirection,
                )
              : null,
            includeAdjacentSectors,
            includedDirections: propagationDirection
              ? this.populationGeospatialService.includedDirections(
                  propagationDirection,
                  includeAdjacentSectors,
                )
              : [],
            radialDistancesKm,
            sectorGrid:
              this.populationGeospatialService.createCompassSectorGrid({
                referenceLatitude: building.latitude,
                referenceLongitude: building.longitude,
                maxDistanceKm: outerDistanceKm,
              }),
            selectedGeometry:
              targetingMode === PopulationTargetingMode.DIRECTIONAL &&
              propagationDirection
                ? this.populationGeospatialService.createSectorGeometry({
                    referenceLatitude: building.latitude,
                    referenceLongitude: building.longitude,
                    maxDistanceKm: outerDistanceKm,
                    propagationDirection,
                    includeAdjacentSectors,
                  })
                : null,
            method: 'CONSERVATIVE_DIRECTIONAL_SECTOR' as const,
          }
        : null;

    return {
      profile,
      program,
      building,
      scenario: {
        id: scenario.id,
        nameFR: scenario.nameFR,
        nameEN: scenario.nameEN,
        scientificGovernance: {
          scenarioUpdatedAt: scenario.updatedAt?.toISOString?.() ?? null,
          dispersionReviewedAt:
            scenario.dispersionReviewedAt?.toISOString() ?? null,
          sourceDocumentId: scenario.dispersionSourceFile?.id ?? null,
          sourceDocumentVersion: scenario.dispersionSourceFile?.version ?? null,
          sourceDocumentAdmissible: this.isDispersionSourceDocumentAdmissible(
            scenario.dispersionSourceFile,
          ),
          zones: targetingZones.map((zone) => ({
            id: zone.id,
            updatedAt: zone.updatedAt?.toISOString?.() ?? null,
            purpose: zone.purpose,
            approvedForAlerting: zone.approvedForAlerting,
          })),
        },
      },
      population: {
        activeSubscriberCount: subscribers.length,
        geolocatedSubscriberCount: geolocatedSubscribers.length,
        unlocatedSubscriberCount:
          subscribers.length - geolocatedSubscribers.length,
        uniqueTargetCount: uniqueTargetIds.size,
        uniqueSmsTargetCount: uniqueSmsTargetIds.size,
        uniqueEmailTargetCount: uniqueEmailTargetIds.size,
      },
      targetedSubscriberIds: [...uniqueTargetIds],
      sensitiveAssets,
      selectedSensitiveAssets,
      zones,
      directionalPlanning,
      // Carte d'urgence : distances de l'étude par niveau d'effet et
      // hypothèse météo (comparée à la météo en direct).
      halos: buildHalos(scenario),
      studyWeather: {
        windSpeedMetersPerSecond: scenario.windSpeedMetersPerSecond,
        atmosphericStabilityClass: scenario.atmosphericStabilityClass,
      },
    };
  }

  private directionalSelectionFromSnapshot(
    snapshot: unknown,
  ): PopulationDirectionalPreviewQueryDto {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      return {};
    }
    const planning = (snapshot as Record<string, unknown>).directionalTargeting;
    if (!planning || typeof planning !== 'object' || Array.isArray(planning)) {
      return {};
    }
    const candidate = planning as Record<string, unknown>;
    const targetingMode = Object.values(PopulationTargetingMode).includes(
      candidate.targetingMode as PopulationTargetingMode,
    )
      ? (candidate.targetingMode as PopulationTargetingMode)
      : undefined;
    const propagationDirection = Object.values(
      PopulationCompassDirection,
    ).includes(candidate.propagationDirection as PopulationCompassDirection)
      ? (candidate.propagationDirection as PopulationCompassDirection)
      : undefined;
    return {
      targetingMode,
      propagationDirection,
      includeAdjacentSectors: candidate.includeAdjacentSectors !== false,
    };
  }

  /**
   * Retourne le roster historique admissible d'un evenement, par identite
   * d'abonne et jamais par destination. Une tentative FAILED est conservee:
   * elle prouve qu'une communication a reellement ete tentee et la destination
   * courante devra de toute facon etre revalidee au freeze.
   */
  private async getAllClearHistoricalRoster(
    programId: string,
    operationalEventId: string,
    excludeAlertId?: string,
  ) {
    const rows =
      (await this.prisma.populationAlertDelivery.findMany({
        where: {
          subscriberId: { not: null },
          status: {
            in: [
              PopulationDeliveryStatus.SENT,
              PopulationDeliveryStatus.DELIVERED,
              PopulationDeliveryStatus.FAILED,
            ],
          },
          alert: {
            programId,
            operationalEventId,
            type: {
              in: [
                PopulationAlertType.EMERGENCY,
                PopulationAlertType.TEST,
                PopulationAlertType.UPDATE,
              ],
            },
            status: {
              in: [
                PopulationAlertStatus.ACTIVE,
                PopulationAlertStatus.ENDED,
                PopulationAlertStatus.FAILED,
              ],
            },
            ...(excludeAlertId ? { id: { not: excludeAlertId } } : {}),
          },
        },
        select: { subscriberId: true, channel: true },
      })) ?? [];

    const channelsBySubscriber = new Map<string, Set<PopulationAlertChannel>>();
    for (const row of rows) {
      if (!row.subscriberId) continue;
      const channels =
        channelsBySubscriber.get(row.subscriberId) ??
        new Set<PopulationAlertChannel>();
      channels.add(row.channel);
      channelsBySubscriber.set(row.subscriberId, channels);
    }
    return channelsBySubscriber;
  }

  private buildAllClearTargetingSnapshot(
    currentTargetIds: Iterable<string>,
    historicalTargetIds: Iterable<string>,
  ) {
    const current = new Set(currentTargetIds);
    const historical = new Set(historicalTargetIds);
    const union = new Set([...historical, ...current]);
    return {
      strategy: 'HISTORICAL_UNION_CURRENT',
      currentZoneSubscriberCount: current.size,
      historicalSubscriberCount: historical.size,
      unionBeforeDeduplicationCount: current.size + historical.size,
      uniqueTargetCount: union.size,
      overlapSubscriberCount: current.size + historical.size - union.size,
    };
  }

  /**
   * Retourne un aperçu agrégé de la population située dans
   * les zones d'impact d'un scénario RUE.
   *
   * Aucune identité, coordonnée ou destination individuelle
   * d'abonné n'est retournée à l'opérateur.
   */
  async getScenarioPopulationPreview(
    buildingId: string,
    scenarioId: string,
    selection: PopulationDirectionalPreviewQueryDto = {},
  ) {
    const targeting = await this.calculateScenarioPopulationTargeting(
      buildingId,
      scenarioId,
      selection,
    );

    return {
      building: {
        id: targeting.building.id,
        name: targeting.building.name,
        address: targeting.building.address,
        city: targeting.building.city,
        province: targeting.building.province,
        latitude: targeting.building.latitude,
        longitude: targeting.building.longitude,
      },

      scenario: targeting.scenario,
      population: targeting.population,
      halos: targeting.halos,
      studyWeather: targeting.studyWeather,
      sensitiveAssets: targeting.sensitiveAssets.map((asset) => ({
        id: asset.id,
        type: asset.type,
        name: asset.name,
        description: asset.description,
        latitude: asset.latitude,
        longitude: asset.longitude,
        positionApproximate: asset.positionApproximate,
        estimatedOccupancy: asset.estimatedOccupancy,
        isSensitive: asset.isSensitive,
        isCritical: asset.isCritical,
        source: asset.source,
        sourceReference: asset.sourceReference,
        validatedAt: asset.validatedAt,
        updatedAt: asset.updatedAt,
        hasCoordinates: asset.hasCoordinates,
        hasGeometry: asset.hasGeometry,
        geographicallyConcerned: asset.geographicallyConcerned,
        matchingZoneIds: asset.matchingZoneIds,
        notificationEligible: asset.notificationEligible,
        selectedForNotification: asset.selectedForNotification,
        availableChannels: asset.availableChannels,
      })),
      directionalPlanning: targeting.directionalPlanning,

      zones: targeting.zones.map((zone) => ({
        id: zone.id,
        code: zone.code,
        nameFR: zone.nameFR,
        nameEN: zone.nameEN,
        geometry: zone.geometry,
        maxDistanceKm: zone.maxDistanceKm,
        protectiveAction: zone.protectiveAction,
        instructionFR: zone.instructionFR,
        instructionEN: zone.instructionEN,
        targetCount: zone.targetCount,
        smsTargetCount: zone.smsTargetCount,
        emailTargetCount: zone.emailTargetCount,
      })),
    };
  }

  /**
   * Crée un brouillon d'alerte Population à partir d'un scénario
   * RUE actif et validé.
   *
   * Aucun SMS ou courriel n'est créé ou envoyé ici.
   * Le brouillon conserve un snapshot du contexte et des zones
   * utilisés au moment de sa création.
   */
  async createAlertDraft(
    buildingId: string,
    dto: CreatePopulationAlertDraftDto,
    actor: {
      type: string;
      id: string;
    },
  ) {
    if (
      dto.type === PopulationAlertType.UPDATE ||
      dto.type === PopulationAlertType.ALL_CLEAR
    ) {
      throw new BadRequestException(
        'UPDATE et ALL_CLEAR doivent être créés depuis le cycle de communication de l’incident',
      );
    }

    const targetingMode = dto.targetingMode ?? PopulationTargetingMode.GLOBAL;
    const targeting = await this.calculateScenarioPopulationTargeting(
      buildingId,
      dto.scenarioId,
      {
        targetingMode,
        propagationDirection: dto.propagationDirection,
        includeAdjacentSectors: true,
        selectedSensitiveAssetIds: dto.selectedSensitiveAssetIds,
      },
    );

    if (
      targeting.program.deliveryMode === PopulationDeliveryMode.LIVE &&
      !dto.targetingConfirmed
    ) {
      throw new BadRequestException(
        'Le périmètre et la direction doivent être confirmés avant de créer le brouillon',
      );
    }

    const titleFR = dto.titleFR.trim();
    const messageFR = dto.messageFR.trim();

    if (!titleFR || !messageFR) {
      throw new BadRequestException(
        'Le titre et le message français sont requis',
      );
    }

    let incidentEventId: string | null = null;

    if (dto.incidentEventId?.trim()) {
      const incidentContext = await this.getPopulationAlertContextForIncident(
        buildingId,
        dto.incidentEventId.trim(),
      );

      incidentEventId = incidentContext.incident.id;
    }

    const createdAt = new Date();

    const contextSnapshot = {
      snapshotVersion: 1,

      directionalTargeting: targeting.directionalPlanning,

      building: {
        id: targeting.building.id,
        name: targeting.building.name,
        address: targeting.building.address,
        city: targeting.building.city,
        province: targeting.building.province,
        latitude: targeting.building.latitude,
        longitude: targeting.building.longitude,
      },

      scenario: {
        id: targeting.scenario.id,
        nameFR: targeting.scenario.nameFR,
        nameEN: targeting.scenario.nameEN,
        scientificGovernance: targeting.scenario.scientificGovernance,
      },

      population: targeting.population,

      sensitiveAssets: targeting.sensitiveAssets.map((asset) => ({
        id: asset.id,
        type: asset.type,
        name: asset.name,
        estimatedOccupancy: asset.estimatedOccupancy,
        isSensitive: asset.isSensitive,
        isCritical: asset.isCritical,
        source: asset.source,
        sourceReference: asset.sourceReference,
        validatedAt: asset.validatedAt?.toISOString() ?? null,
        updatedAt: asset.updatedAt.toISOString(),
        hasCoordinates: asset.hasCoordinates,
        hasGeometry: asset.hasGeometry,
        geographicallyConcerned: asset.geographicallyConcerned,
        matchingZoneIds: asset.matchingZoneIds,
        notificationEligible: asset.notificationEligible,
        selectedForNotification: asset.selectedForNotification,
        availableChannels: asset.availableChannels,
      })),

      targeting: {
        zoneCount: targeting.zones.length,
        calculatedAt: createdAt.toISOString(),
      },

      communication: {
        incidentEventId,
        type: dto.type,
      },
    };

    return this.prisma.$transaction(async (tx) => {
      const startsOperationalEvent =
        dto.type === PopulationAlertType.EMERGENCY ||
        dto.type === PopulationAlertType.TEST;

      const operationalEvent = startsOperationalEvent
        ? await this.operationalEvents.createOperationalEventInTransaction(tx, {
            organizationId: targeting.building.organizationId,
            programId: targeting.program.id,
            emergencyScenarioId: targeting.scenario.id,
            incidentEventId: incidentEventId ?? undefined,
            startedByType: actor.type as CoroActorType,
            startedById: actor.id,
            startedAt: createdAt,
          })
        : null;

      const alert = await tx.populationAlert.create({
        data: {
          programId: targeting.program.id,
          incidentEventId,
          emergencyScenarioId: targeting.scenario.id,
          operationalEventId: operationalEvent?.id,
          cycleSequence: operationalEvent ? 1 : null,

          type: dto.type,
          status: PopulationAlertStatus.DRAFT,

          titleFR,
          titleEN: dto.titleEN?.trim() || null,

          messageFR,
          messageEN: dto.messageEN?.trim() || null,

          instructionFR: dto.instructionFR?.trim() || null,
          instructionEN: dto.instructionEN?.trim() || null,

          createdByType: actor.type as any,
          createdById: actor.id,

          contextSnapshot: operationalEvent
            ? {
                ...contextSnapshot,
                communication: {
                  ...contextSnapshot.communication,
                  operationalEventId: operationalEvent.id,
                  cycleSequence: 1,
                },
              }
            : contextSnapshot,
        },
      });

      if (targeting.zones.length > 0) {
        await tx.populationAlertZone.createMany({
          data: targeting.zones.map((zone) => ({
            alertId: alert.id,
            impactZoneId: zone.id,

            zoneCodeSnapshot: zone.code,
            zoneNameFRSnapshot: zone.nameFR,
            zoneNameENSnapshot: zone.nameEN,

            geometrySnapshot:
              zone.geometry === null
                ? Prisma.JsonNull
                : (zone.geometry as Prisma.InputJsonValue),

            maxDistanceKmSnapshot: zone.maxDistanceKm,

            protectiveActionSnapshot: zone.protectiveAction,

            instructionFRSnapshot: zone.instructionFR,

            instructionENSnapshot: zone.instructionEN,

            targetedSubscriberCount: zone.targetCount,
          })),
        });
      }

      const institutionTargets = targeting.selectedSensitiveAssets.flatMap(
        (asset) =>
          asset.eligibleContacts.map((contact) => ({
            alertId: alert.id,
            surroundingAssetId: asset.id,
            surroundingAssetContactId: contact.id,
            assetNameSnapshot: asset.name,
            assetTypeSnapshot: asset.type,
            sourceSnapshot: asset.source,
            sourceReferenceSnapshot: asset.sourceReference,
            assetValidatedAtSnapshot: asset.validatedAt!,
            contactRoleSnapshot: contact.roleDescription,
            phoneSnapshot: contact.phone?.trim() || null,
            emailSnapshot: contact.email?.trim().toLowerCase() || null,
            selectedByType: actor.type as CoroActorType,
            selectedById: actor.id,
            selectedAt: createdAt,
          })),
      );
      if (institutionTargets.length > 0) {
        await tx.populationAlertInstitutionTarget.createMany({
          data: institutionTargets,
          skipDuplicates: true,
        });
      }

      return tx.populationAlert.findUnique({
        where: {
          id: alert.id,
        },
        include: {
          zones: {
            orderBy: {
              zoneCodeSnapshot: 'asc',
            },
          },
          institutionTargets: {
            orderBy: [{ assetNameSnapshot: 'asc' }, { id: 'asc' }],
          },
        },
      });
    });
  }

  /**
   * Charge une alerte Population appartenant au programme
   * opérationnel du bâtiment.
   */
  private async getPopulationAlertForBuilding(
    buildingId: string,
    alertId: string,
  ) {
    const profile = await this.assertPopulationOperational(buildingId);

    const program = profile.populationProgram;

    if (!program) {
      throw new BadRequestException(
        'Le programme Sentinelle Population n’est pas actif',
      );
    }

    const alert = await this.prisma.populationAlert.findFirst({
      where: {
        id: alertId,
        programId: program.id,
      },
      include: {
        zones: {
          orderBy: {
            zoneCodeSnapshot: 'asc',
          },
        },
        institutionTargets: {
          orderBy: [{ assetNameSnapshot: 'asc' }, { id: 'asc' }],
        },
      },
    });

    if (!alert) {
      throw new NotFoundException('Alerte Sentinelle Population introuvable');
    }

    return {
      profile,
      program,
      alert,
    };
  }

  /**
   * Charge une alerte Population historique appartenant au
   * programme du bâtiment.
   *
   * Contrairement à getPopulationAlertForBuilding(), cette
   * lecture n'exige pas que Sentinelle Population soit encore
   * opérationnel.
   *
   * Elle permet notamment de clôturer proprement une alerte
   * déjà diffusée après suspension ou désactivation du programme,
   * sans rouvrir les opérations de création ou de diffusion.
   */
  private async getPopulationAlertHistoricalForBuilding(
    buildingId: string,
    alertId: string,
  ) {
    const profile = await this.prisma.rueFacilityProfile.findUnique({
      where: {
        buildingId,
      },
      include: {
        populationProgram: true,
      },
    });

    if (!profile) {
      throw new NotFoundException('Profil RUE introuvable pour ce bâtiment');
    }

    const program = profile.populationProgram;

    if (!program) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    const alert = await this.prisma.populationAlert.findFirst({
      where: {
        id: alertId,
        programId: program.id,
      },
      include: {
        zones: {
          orderBy: {
            zoneCodeSnapshot: 'asc',
          },
        },
        institutionTargets: {
          orderBy: [{ assetNameSnapshot: 'asc' }, { id: 'asc' }],
        },
      },
    });

    if (!alert) {
      throw new NotFoundException('Alerte Sentinelle Population introuvable');
    }

    return {
      profile,
      program,
      alert,
    };
  }

  /**
   * Retourne une alerte Population et ses zones figées.
   *
   * Les livraisons individuelles ne sont volontairement pas
   * chargées par cette vue.
   */
  async getAlert(buildingId: string, alertId: string) {
    const { alert } = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );

    return alert;
  }

  /**
   * Retourne l'état de diffusion d'une alerte Population.
   *
   * Cette vue est volontairement non nominative :
   * - aucune destination SMS ou courriel;
   * - aucune identité d'abonné;
   * - uniquement les statuts, canaux, langues et horodatages
   *   nécessaires au suivi opérationnel et à la preuve de diffusion.
   *
   * La lecture est historique : elle demeure disponible même si
   * le programme Population est ensuite suspendu ou désactivé.
   */
  async getAlertDeliveryStatus(buildingId: string, alertId: string) {
    const { alert } = await this.getPopulationAlertHistoricalForBuilding(
      buildingId,
      alertId,
    );

    const deliveries = await this.prisma.populationAlertDelivery.findMany({
      where: {
        alertId: alert.id,
      },
      select: {
        id: true,
        idempotencyKey: true,
        channel: true,
        status: true,
        language: true,
        queuedAt: true,
        sentAt: true,
        deliveredAt: true,
        failedAt: true,
        cancelledAt: true,
        provider: true,
        suppressionReason: true,
        nextAttemptAt: true,
        outcomeUnknownAt: true,
        attemptCount: true,
      },
      orderBy: [
        {
          queuedAt: 'asc',
        },
        {
          id: 'asc',
        },
      ],
    });

    const counts = {
      total: deliveries.length,
      queued: 0,
      sending: 0,
      sent: 0,
      delivered: 0,
      failed: 0,
      cancelled: 0,
      suppressed: 0,
      retryPending: 0,
      reconciliationRequired: 0,
      sms: 0,
      email: 0,
    };

    for (const delivery of deliveries) {
      if (delivery.channel === PopulationAlertChannel.SMS) {
        counts.sms += 1;
      }

      if (delivery.channel === PopulationAlertChannel.EMAIL) {
        counts.email += 1;
      }

      switch (delivery.status) {
        case PopulationDeliveryStatus.QUEUED:
          counts.queued += 1;
          break;

        case PopulationDeliveryStatus.SENDING:
          counts.sending += 1;
          break;

        case PopulationDeliveryStatus.SENT:
          counts.sent += 1;
          break;

        case PopulationDeliveryStatus.DELIVERED:
          counts.delivered += 1;
          break;

        case PopulationDeliveryStatus.FAILED:
          counts.failed += 1;
          break;

        case PopulationDeliveryStatus.CANCELLED:
          counts.cancelled += 1;
          break;

        case PopulationDeliveryStatus.SUPPRESSED:
          counts.suppressed += 1;
          break;
      }

      if (
        delivery.status === PopulationDeliveryStatus.QUEUED &&
        delivery.nextAttemptAt
      ) {
        counts.retryPending += 1;
      }
      if (
        delivery.status === PopulationDeliveryStatus.SENDING &&
        delivery.outcomeUnknownAt
      ) {
        counts.reconciliationRequired += 1;
      }
    }

    return {
      alert: {
        id: alert.id,
        status: alert.status,
        type: alert.type,
        titleFR: alert.titleFR,
        deliveryMode: alert.deliveryModeSnapshot,
        incidentEventId: alert.incidentEventId,
        recipientsFrozenAt: alert.recipientsFrozenAt,
        sendingAt: alert.sendingAt,
        activatedAt: alert.activatedAt,
        endedAt: alert.endedAt,
        cancelledAt: alert.cancelledAt,
        createdAt: alert.createdAt,
        updatedAt: alert.updatedAt,
      },
      counts,
      deliveries,
    };
  }

  /**
   * Retourne la chronologie immuable des communications Population
   * rattachées à un incident.
   *
   * Les destinations individuelles et les identités des abonnés
   * ne sont jamais exposées dans cette vue.
   */
  async getIncidentAlertHistory(buildingId: string, incidentEventId: string) {
    const { program } =
      await this.getPopulationAlertHistoricalContextForIncident(
        buildingId,
        incidentEventId,
      );

    const alerts = await this.prisma.populationAlert.findMany({
      where: {
        programId: program.id,
        incidentEventId,
      },
      include: {
        zones: {
          orderBy: {
            zoneCodeSnapshot: 'asc',
          },
        },
        deliveries: {
          select: {
            id: true,
            channel: true,
            status: true,
            language: true,
            queuedAt: true,
            sentAt: true,
            deliveredAt: true,
            failedAt: true,
            cancelledAt: true,
            provider: true,
          },
          orderBy: {
            queuedAt: 'asc',
          },
        },
      },
      orderBy: [
        {
          createdAt: 'asc',
        },
        {
          id: 'asc',
        },
      ],
    });

    return alerts;
  }

  /**
   * Vérifie qu'un incident appartient au bâtiment et à l'organisation
   * couverts par le programme Population courant.
   *
   * Cette méthode constitue la frontière entre le module Incident
   * et le cycle historique des communications Population.
   */
  /**
   * Résout le contexte nécessaire à la consultation de
   * l'historique Population d'un incident.
   *
   * Contrairement aux opérations de diffusion, la lecture
   * historique ne dépend pas de l'état opérationnel actuel
   * de Sentinelle Population.
   *
   * Un programme suspendu, archivé ou ultérieurement
   * désactivé conserve donc son historique consultable.
   */
  private async getPopulationAlertHistoricalContextForIncident(
    buildingId: string,
    incidentEventId: string,
  ) {
    const profile = await this.prisma.rueFacilityProfile.findUnique({
      where: {
        buildingId,
      },
      include: {
        populationProgram: true,
      },
    });

    if (!profile) {
      throw new NotFoundException('Profil RUE introuvable pour ce bâtiment');
    }

    const program = profile.populationProgram;

    if (!program) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    const building = await this.prisma.building.findUnique({
      where: {
        id: buildingId,
      },
      select: {
        id: true,
        organizationId: true,
      },
    });

    if (!building) {
      throw new NotFoundException('Bâtiment introuvable');
    }

    const incident = await this.prisma.incidentEvent.findFirst({
      where: {
        id: incidentEventId,
        buildingId: building.id,
        organizationId: building.organizationId,
      },
      select: {
        id: true,
        buildingId: true,
        organizationId: true,
      },
    });

    if (!incident) {
      throw new NotFoundException('Incident introuvable pour ce bâtiment');
    }

    return {
      profile,
      program,
      incident,
    };
  }

  private async getPopulationAlertContextForIncident(
    buildingId: string,
    incidentEventId: string,
  ) {
    const profile = await this.assertPopulationOperational(buildingId);

    const program = profile.populationProgram;

    if (!program) {
      throw new BadRequestException(
        'Le programme Sentinelle Population n’est pas actif',
      );
    }

    const building = await this.prisma.building.findUnique({
      where: {
        id: buildingId,
      },
      select: {
        id: true,
        organizationId: true,
      },
    });

    if (!building) {
      throw new NotFoundException('Bâtiment introuvable');
    }

    const incident = await this.prisma.incidentEvent.findFirst({
      where: {
        id: incidentEventId,
        buildingId,
        organizationId: building.organizationId,
      },
      select: {
        id: true,
        buildingId: true,
        organizationId: true,
      },
    });

    if (!incident) {
      throw new NotFoundException('Incident introuvable pour ce bâtiment');
    }

    return {
      profile,
      program,
      incident,
    };
  }

  /**
   * Crée une nouvelle communication UPDATE ou ALL_CLEAR
   * dans le cycle d'un incident existant.
   *
   * Chaque communication est un PopulationAlert distinct.
   * Une communication historique n'est jamais réécrite.
   */
  async createIncidentFollowUpDraft(
    buildingId: string,
    organizationId: string,
    incidentEventId: string,
    sourceAlertId: string,
    type: PopulationAlertType,
    content: {
      clientIntentId?: string;
      titleFR: string;
      titleEN?: string;
      messageFR: string;
      messageEN?: string;
      instructionFR?: string;
      instructionEN?: string;
    },
    actor: {
      type: string;
      id: string;
    },
  ) {
    const { alert, program } =
      await this.getPopulationAlertHistoricalForBuilding(
        buildingId,
        sourceAlertId,
      );
    if (!alert.operationalEventId) {
      throw new BadRequestException(
        'Cette communication historique n’appartient à aucun événement Population',
      );
    }
    if (alert.incidentEventId !== incidentEventId) {
      throw new BadRequestException(
        'La communication ne correspond pas à cet incident',
      );
    }
    const event = await this.operationalEvents.getOperationalEvent(
      organizationId,
      program.id,
      alert.operationalEventId,
    );
    if (event.incidentEventId !== incidentEventId) {
      throw new BadRequestException(
        'L’événement Population ne correspond pas à cet incident',
      );
    }
    return this.createOperationalFollowUpDraft(
      buildingId,
      organizationId,
      event.id,
      sourceAlertId,
      type,
      content,
      actor,
    );
  }

  async createOperationalFollowUpDraft(
    buildingId: string,
    organizationId: string,
    operationalEventId: string,
    sourceAlertId: string,
    type: PopulationAlertType,
    content: {
      clientIntentId?: string;
      titleFR: string;
      titleEN?: string;
      messageFR: string;
      messageEN?: string;
      instructionFR?: string;
      instructionEN?: string;
    },
    actor: { type: string; id: string },
  ) {
    if (
      type !== PopulationAlertType.UPDATE &&
      type !== PopulationAlertType.ALL_CLEAR
    ) {
      throw new BadRequestException(
        'Le type de suivi doit être UPDATE ou ALL_CLEAR',
      );
    }

    const titleFR = content.titleFR?.trim();
    const messageFR = content.messageFR?.trim();

    if (!titleFR) {
      throw new BadRequestException('Le titre français est obligatoire');
    }

    if (!messageFR) {
      throw new BadRequestException('Le message français est obligatoire');
    }

    const profile = await this.assertPopulationOperational(buildingId);
    const program = profile.populationProgram;
    if (!program) {
      throw new BadRequestException(
        'Le programme Sentinelle Population n’est pas actif',
      );
    }
    const event = await this.operationalEvents.assertOperationalEventActive(
      organizationId,
      program.id,
      operationalEventId,
    );
    const hasClientIntent = Boolean(content.clientIntentId);
    const clientIntentId = content.clientIntentId ?? randomUUID();

    const existingIntent = hasClientIntent
      ? await this.prisma.populationAlert.findFirst({
          where: {
            operationalEventId: event.id,
            clientIntentId,
          },
          include: { zones: { orderBy: { zoneCodeSnapshot: 'asc' } } },
        })
      : null;
    if (existingIntent) {
      if (
        existingIntent.type !== type ||
        existingIntent.contextSnapshot === null ||
        (existingIntent.contextSnapshot as any)?.communication
          ?.sourceAlertId !== sourceAlertId
      ) {
        throw new ConflictException(
          'Cette clé d’intention est déjà associée à une autre opération',
        );
      }
      const { clientIntentId: _clientIntentId, ...alert } = existingIntent;
      return alert;
    }

    const sourceAlert = await this.prisma.populationAlert.findFirst({
      where: {
        id: sourceAlertId,
        programId: program.id,
        operationalEventId,
      },
      include: {
        zones: {
          orderBy: {
            zoneCodeSnapshot: 'asc',
          },
        },
      },
    });

    if (!sourceAlert) {
      throw new NotFoundException(
        'Alerte source introuvable pour cet événement',
      );
    }

    if (
      sourceAlert.status !== PopulationAlertStatus.ACTIVE &&
      sourceAlert.status !== PopulationAlertStatus.ENDED
    ) {
      throw new BadRequestException(
        'Le suivi doit être créé à partir d’une alerte déjà diffusée',
      );
    }

    if (!sourceAlert.emergencyScenarioId) {
      throw new BadRequestException(
        'L’alerte source n’est liée à aucun scénario RUE',
      );
    }

    /*
     * Le ciblage est recalculé au moment du nouveau message.
     * Le nouvel UPDATE / ALL_CLEAR possède donc son propre
     * snapshot historique de population et de zones.
     */
    const targeting = await this.calculateScenarioPopulationTargeting(
      buildingId,
      sourceAlert.emergencyScenarioId,
      this.directionalSelectionFromSnapshot(sourceAlert.contextSnapshot),
    );

    const allClearHistoricalRoster =
      type === PopulationAlertType.ALL_CLEAR
        ? await this.getAllClearHistoricalRoster(program.id, event.id)
        : null;
    const allClearTargeting = allClearHistoricalRoster
      ? this.buildAllClearTargetingSnapshot(
          targeting.targetedSubscriberIds,
          allClearHistoricalRoster.keys(),
        )
      : null;

    const createdAt = new Date();

    const contextSnapshot = {
      snapshotVersion: 1,

      directionalTargeting: targeting.directionalPlanning,

      building: {
        id: targeting.building.id,
        name: targeting.building.name,
        address: targeting.building.address,
        city: targeting.building.city,
        province: targeting.building.province,
        latitude: targeting.building.latitude,
        longitude: targeting.building.longitude,
      },

      scenario: {
        id: targeting.scenario.id,
        nameFR: targeting.scenario.nameFR,
        nameEN: targeting.scenario.nameEN,
        scientificGovernance: targeting.scenario.scientificGovernance,
      },

      population: targeting.population,

      targeting: {
        zoneCount: targeting.zones.length,
        calculatedAt: createdAt.toISOString(),
        ...(allClearTargeting ?? {}),
      },

      communication: {
        incidentEventId: event.incidentEventId,
        operationalEventId: event.id,
        sourceAlertId: sourceAlert.id,
        type,
      },
    };

    try {
      return await this.prisma.$transaction(async (tx) => {
        const cycleSequence = await this.operationalEvents.allocateNextSequence(
          tx,
          organizationId,
          program.id,
          event.id,
        );

        const transactionalSource = await tx.populationAlert.findFirst({
          where: {
            id: sourceAlertId,
            programId: program.id,
            operationalEventId: event.id,
            status: {
              in: [PopulationAlertStatus.ACTIVE, PopulationAlertStatus.ENDED],
            },
          },
          select: { id: true },
        });
        if (!transactionalSource) {
          throw new BadRequestException(
            'La communication source n’est pas une communication diffusée de cet événement',
          );
        }

        const existingAllClear = await tx.populationAlert.findFirst({
          where: {
            programId: program.id,
            operationalEventId: event.id,
            type: PopulationAlertType.ALL_CLEAR,
            status: { not: PopulationAlertStatus.CANCELLED },
          },
          select: { id: true },
        });
        if (existingAllClear) {
          throw new BadRequestException(
            type === PopulationAlertType.UPDATE
              ? 'Une mise à jour ne peut plus être créée après un ALL_CLEAR'
              : 'Un ALL_CLEAR existe déjà pour cet événement',
          );
        }

        let alert;

        try {
          alert = await tx.populationAlert.create({
            data: {
              programId: program.id,
              incidentEventId: event.incidentEventId,
              emergencyScenarioId: targeting.scenario.id,
              operationalEventId: event.id,
              cycleSequence,
              clientIntentId,

              type,
              status: PopulationAlertStatus.DRAFT,

              titleFR,
              titleEN: content.titleEN?.trim() || null,

              messageFR,
              messageEN: content.messageEN?.trim() || null,

              instructionFR: content.instructionFR?.trim() || null,

              instructionEN: content.instructionEN?.trim() || null,

              createdByType: actor.type as any,
              createdById: actor.id,

              contextSnapshot: {
                ...contextSnapshot,
                communication: {
                  ...contextSnapshot.communication,
                  cycleSequence,
                },
              },
            },
          });
        } catch (error) {
          /*
           * La vérification applicative effectuée avant la
           * transaction couvre le fonctionnement normal.
           *
           * L'index unique partiel PostgreSQL constitue la
           * dernière barrière contre deux créations ALL_CLEAR
           * réellement concurrentes.
           */
          throw error;
        }

        if (targeting.zones.length > 0) {
          await tx.populationAlertZone.createMany({
            data: targeting.zones.map((zone) => ({
              alertId: alert.id,
              impactZoneId: zone.id,

              zoneCodeSnapshot: zone.code,
              zoneNameFRSnapshot: zone.nameFR,
              zoneNameENSnapshot: zone.nameEN,

              geometrySnapshot:
                zone.geometry === null
                  ? Prisma.JsonNull
                  : (zone.geometry as Prisma.InputJsonValue),

              maxDistanceKmSnapshot: zone.maxDistanceKm,

              protectiveActionSnapshot: zone.protectiveAction,

              instructionFRSnapshot: zone.instructionFR,

              instructionENSnapshot: zone.instructionEN,

              targetedSubscriberCount: zone.targetCount,
            })),
          });
        }

        const result = await tx.populationAlert.findUnique({
          where: {
            id: alert.id,
          },
          include: {
            zones: {
              orderBy: {
                zoneCodeSnapshot: 'asc',
              },
            },
          },
        });
        if (!result) throw new Error('Communication Population introuvable');
        const { clientIntentId: _clientIntentId, ...publicResult } = result;
        return publicResult;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const replay = hasClientIntent
          ? await this.prisma.populationAlert.findFirst({
              where: {
                operationalEventId: event.id,
                clientIntentId,
              },
              include: { zones: { orderBy: { zoneCodeSnapshot: 'asc' } } },
            })
          : null;
        if (replay) {
          const { clientIntentId: _clientIntentId, ...publicReplay } = replay;
          return publicReplay;
        }
        if (type === PopulationAlertType.ALL_CLEAR) {
          throw new ConflictException(
            'Un ALL_CLEAR existe déjà pour cet événement',
          );
        }
      }
      throw error;
    }
  }

  private async getOperationalEventProgramContext(
    buildingId: string,
    organizationId: string,
  ) {
    const profile = await this.prisma.rueFacilityProfile.findUnique({
      where: { buildingId },
      select: {
        building: { select: { organizationId: true } },
        populationProgram: { select: { id: true } },
      },
    });
    if (
      !profile ||
      profile.building.organizationId !== organizationId ||
      !profile.populationProgram
    ) {
      throw new NotFoundException('Événement Population introuvable');
    }
    return profile.populationProgram;
  }

  private async getOperationalEventView(
    organizationId: string,
    programId: string,
    eventId: string,
  ) {
    const event = await this.prisma.populationOperationalEvent.findFirst({
      where: { id: eventId, organizationId, programId },
      select: {
        id: true,
        status: true,
        programId: true,
        emergencyScenarioId: true,
        incidentEventId: true,
        startedAt: true,
        startedByType: true,
        startedById: true,
        endedAt: true,
        endedByType: true,
        endedById: true,
        closeReason: true,
        createdAt: true,
        updatedAt: true,
        emergencyScenario: {
          select: { id: true, nameFR: true, nameEN: true },
        },
        alerts: {
          select: {
            id: true,
            type: true,
            status: true,
            cycleSequence: true,
            titleFR: true,
            titleEN: true,
            createdAt: true,
            readyAt: true,
            approvedAt: true,
            recipientsFrozenAt: true,
            deliveryModeSnapshot: true,
            sendingAt: true,
            activatedAt: true,
            endedAt: true,
            cancelledAt: true,
            contextSnapshot: true,
            deliveries: {
              select: { status: true, channel: true, subscriberId: true },
            },
          },
          orderBy: [{ cycleSequence: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });
    if (!event) {
      throw new NotFoundException('Événement Population introuvable');
    }

    const alerts = event.alerts.map(({ deliveries, ...alert }) => {
      const deliveryCounts = deliveries.reduce<Record<string, number>>(
        (counts, delivery) => {
          counts[delivery.status] = (counts[delivery.status] ?? 0) + 1;
          return counts;
        },
        {},
      );
      const deliveryChannelCounts = deliveries.reduce<Record<string, number>>(
        (counts, delivery) => {
          counts[delivery.channel] = (counts[delivery.channel] ?? 0) + 1;
          return counts;
        },
        {},
      );
      const materializedSubscriberCount = new Set(
        deliveries
          .map((delivery) => delivery.subscriberId)
          .filter((subscriberId): subscriberId is string =>
            Boolean(subscriberId),
          ),
      ).size;
      const deliverableDeliveryCount = deliveries.filter(
        (delivery) =>
          delivery.status !== PopulationDeliveryStatus.SUPPRESSED &&
          delivery.status !== PopulationDeliveryStatus.CANCELLED,
      ).length;
      const targeting =
        alert.contextSnapshot &&
        typeof alert.contextSnapshot === 'object' &&
        !Array.isArray(alert.contextSnapshot) &&
        'targeting' in alert.contextSnapshot &&
        alert.contextSnapshot.targeting &&
        typeof alert.contextSnapshot.targeting === 'object' &&
        !Array.isArray(alert.contextSnapshot.targeting)
          ? alert.contextSnapshot.targeting
          : null;
      const snapshotPopulation =
        alert.contextSnapshot &&
        typeof alert.contextSnapshot === 'object' &&
        !Array.isArray(alert.contextSnapshot) &&
        'population' in alert.contextSnapshot &&
        alert.contextSnapshot.population &&
        typeof alert.contextSnapshot.population === 'object' &&
        !Array.isArray(alert.contextSnapshot.population)
          ? alert.contextSnapshot.population
          : null;
      const targetedSubscriberCount =
        materializedSubscriberCount ||
        (targeting &&
        'uniqueTargetCount' in targeting &&
        typeof targeting.uniqueTargetCount === 'number'
          ? targeting.uniqueTargetCount
          : snapshotPopulation &&
              'uniqueTargetCount' in snapshotPopulation &&
              typeof snapshotPopulation.uniqueTargetCount === 'number'
            ? snapshotPopulation.uniqueTargetCount
            : 0);
      const { contextSnapshot: _contextSnapshot, ...publicAlert } = alert;
      return {
        ...publicAlert,
        deliveryCounts,
        deliveryChannelCounts,
        targetedSubscriberCount,
        deliverableDeliveryCount,
        targeting,
      };
    });

    return {
      ...event,
      alerts,
      communicationCount: alerts.length,
      latestCommunication: alerts.at(-1) ?? null,
    };
  }

  async getActiveOperationalEvent(buildingId: string, organizationId: string) {
    const program = await this.getOperationalEventProgramContext(
      buildingId,
      organizationId,
    );
    const event = await this.operationalEvents.getActiveOperationalEvent(
      organizationId,
      program.id,
    );
    return event
      ? this.getOperationalEventView(organizationId, program.id, event.id)
      : null;
  }

  async listLegacyActiveAlerts(buildingId: string, organizationId: string) {
    const program = await this.getOperationalEventProgramContext(
      buildingId,
      organizationId,
    );
    const alerts = await this.prisma.populationAlert.findMany({
      where: {
        programId: program.id,
        status: PopulationAlertStatus.ACTIVE,
        operationalEventId: null,
      },
      select: {
        id: true,
        type: true,
        status: true,
        titleFR: true,
        createdAt: true,
        readyAt: true,
        approvedAt: true,
        recipientsFrozenAt: true,
        activatedAt: true,
        endedAt: true,
        deliveryModeSnapshot: true,
        deliveries: {
          select: { status: true, subscriberId: true },
        },
      },
      orderBy: [{ activatedAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });

    return alerts.map(({ deliveries, ...alert }) => {
      const targeted = new Set(
        deliveries
          .map((delivery) => delivery.subscriberId)
          .filter((subscriberId): subscriberId is string =>
            Boolean(subscriberId),
          ),
      ).size;
      const count = (status: PopulationDeliveryStatus) =>
        deliveries.filter(
          (delivery) =>
            (delivery.status as PopulationDeliveryStatus) === status,
        ).length;

      return {
        ...alert,
        targeted,
        deliverable: deliveries.filter(
          (delivery) =>
            delivery.status !== PopulationDeliveryStatus.SUPPRESSED &&
            delivery.status !== PopulationDeliveryStatus.CANCELLED,
        ).length,
        sent: count(PopulationDeliveryStatus.SENT),
        delivered: count(PopulationDeliveryStatus.DELIVERED),
        failed: count(PopulationDeliveryStatus.FAILED),
        suppressed: count(PopulationDeliveryStatus.SUPPRESSED),
      };
    });
  }

  async listOperationalEvents(
    buildingId: string,
    organizationId: string,
    limit = 50,
  ) {
    const program = await this.getOperationalEventProgramContext(
      buildingId,
      organizationId,
    );
    const events = await this.prisma.populationOperationalEvent.findMany({
      where: {
        organizationId,
        programId: program.id,
        status: {
          in: [
            PopulationOperationalEventStatus.ACTIVE,
            PopulationOperationalEventStatus.ENDED,
            PopulationOperationalEventStatus.CANCELLED,
          ],
        },
      },
      select: { id: true },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(limit, 1), 50),
    });
    return Promise.all(
      events.map((event) =>
        this.getOperationalEventView(organizationId, program.id, event.id),
      ),
    );
  }

  async listLegacyAlertHistory(
    buildingId: string,
    organizationId: string,
    limit = 50,
  ) {
    const program = await this.getOperationalEventProgramContext(
      buildingId,
      organizationId,
    );
    const alerts = await this.prisma.populationAlert.findMany({
      where: {
        programId: program.id,
        operationalEventId: null,
        status: {
          in: [
            PopulationAlertStatus.ACTIVE,
            PopulationAlertStatus.ENDED,
            PopulationAlertStatus.CANCELLED,
            PopulationAlertStatus.FAILED,
          ],
        },
      },
      select: {
        id: true,
        type: true,
        status: true,
        titleFR: true,
        createdAt: true,
        readyAt: true,
        approvedAt: true,
        recipientsFrozenAt: true,
        activatedAt: true,
        endedAt: true,
        cancelledAt: true,
        deliveryModeSnapshot: true,
        createdByType: true,
        approvedByType: true,
        sentByType: true,
        endedByType: true,
        deliveries: {
          select: {
            status: true,
            subscriberId: true,
            nextAttemptAt: true,
            outcomeUnknownAt: true,
          },
        },
      },
      orderBy: [{ activatedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(limit, 1), 50),
    });
    return alerts.map(({ deliveries, ...alert }) => {
      const count = (status: PopulationDeliveryStatus) =>
        deliveries.filter(
          (delivery) =>
            (delivery.status as PopulationDeliveryStatus) === status,
        ).length;
      return {
        ...alert,
        targeted: new Set(
          deliveries.map((delivery) => delivery.subscriberId).filter(Boolean),
        ).size,
        deliverable: deliveries.filter(
          (delivery) =>
            delivery.status !== PopulationDeliveryStatus.SUPPRESSED &&
            delivery.status !== PopulationDeliveryStatus.CANCELLED,
        ).length,
        sent: count(PopulationDeliveryStatus.SENT),
        delivered: count(PopulationDeliveryStatus.DELIVERED),
        failed: count(PopulationDeliveryStatus.FAILED),
        suppressed: count(PopulationDeliveryStatus.SUPPRESSED),
        retryPending: deliveries.filter(
          (delivery) =>
            delivery.status === PopulationDeliveryStatus.QUEUED &&
            delivery.nextAttemptAt,
        ).length,
        reconciliation: deliveries.filter(
          (delivery) =>
            delivery.status === PopulationDeliveryStatus.SENDING &&
            delivery.outcomeUnknownAt,
        ).length,
      };
    });
  }

  async getOperationalEvent(
    buildingId: string,
    organizationId: string,
    eventId: string,
  ) {
    const program = await this.getOperationalEventProgramContext(
      buildingId,
      organizationId,
    );
    return this.getOperationalEventView(organizationId, program.id, eventId);
  }

  async listOperationalEventAlerts(
    buildingId: string,
    organizationId: string,
    eventId: string,
  ) {
    const event = await this.getOperationalEvent(
      buildingId,
      organizationId,
      eventId,
    );
    return event.alerts;
  }

  async closeOperationalEvent(
    buildingId: string,
    organizationId: string,
    eventId: string,
    dto: ClosePopulationOperationalEventDto,
    actor: { type: string; id: string },
  ) {
    const program = await this.getOperationalEventProgramContext(
      buildingId,
      organizationId,
    );
    const reason = dto.closeReason?.trim() || null;

    await this.prisma.$transaction(async (tx) => {
      const event = await tx.populationOperationalEvent.findFirst({
        where: { id: eventId, organizationId, programId: program.id },
        select: { id: true, status: true },
      });
      if (!event) {
        throw new NotFoundException('Événement Population introuvable');
      }
      if (event.status === PopulationOperationalEventStatus.ENDED) {
        return;
      }
      if (event.status !== PopulationOperationalEventStatus.ACTIVE) {
        throw new BadRequestException(
          'Seul un événement Population ACTIVE peut être clôturé',
        );
      }

      const allClear = await tx.populationAlert.findFirst({
        where: {
          operationalEventId: event.id,
          type: PopulationAlertType.ALL_CLEAR,
          status: { not: PopulationAlertStatus.CANCELLED },
        },
        select: {
          id: true,
          status: true,
          deliveryModeSnapshot: true,
          deliveries: {
            select: { status: true, outcomeUnknownAt: true },
          },
        },
        orderBy: { cycleSequence: 'desc' },
      });

      if (dto.forceClose) {
        if (!reason) {
          throw new BadRequestException(
            'Un motif est obligatoire pour une clôture exceptionnelle',
          );
        }
      } else {
        if (!allClear) {
          throw new BadRequestException(
            'Un ALL_CLEAR diffusé est requis avant la clôture',
          );
        }
        if (
          allClear.status !== PopulationAlertStatus.ACTIVE &&
          allClear.status !== PopulationAlertStatus.ENDED
        ) {
          throw new BadRequestException(
            'Le ALL_CLEAR doit avoir été diffusé avant la clôture',
          );
        }
        const pending = allClear.deliveries.some(
          (delivery) =>
            delivery.status === PopulationDeliveryStatus.QUEUED ||
            delivery.status === PopulationDeliveryStatus.SENDING ||
            delivery.outcomeUnknownAt !== null,
        );
        if (pending) {
          throw new BadRequestException(
            'La diffusion ALL_CLEAR comporte encore des traitements ou réconciliations en attente',
          );
        }
        // Mode test : la diffusion est simulée (communications
        // « supprimées » par conception), donc aucune livraison réelle
        // n'est attendue pour clore l'exercice.
        const sandbox =
          allClear.deliveryModeSnapshot === PopulationDeliveryMode.SANDBOX;
        const successful =
          sandbox ||
          allClear.deliveries.some(
            (delivery) =>
              delivery.status === PopulationDeliveryStatus.SENT ||
              delivery.status === PopulationDeliveryStatus.DELIVERED,
          );
        if (!successful) {
          throw new BadRequestException(
            'Le ALL_CLEAR n’a aucune livraison confirmée',
          );
        }
        const incompleteStatuses: PopulationDeliveryStatus[] = [
          PopulationDeliveryStatus.FAILED,
          PopulationDeliveryStatus.SUPPRESSED,
          PopulationDeliveryStatus.CANCELLED,
        ];
        const incomplete = allClear.deliveries.some(
          (delivery) =>
            incompleteStatuses.includes(delivery.status) &&
            !(
              sandbox && delivery.status === PopulationDeliveryStatus.SUPPRESSED
            ),
        );
        if (incomplete && (!dto.confirmIncompleteDelivery || !reason)) {
          throw new BadRequestException(
            'La confirmation et un motif sont requis pour une diffusion incomplète',
          );
        }
      }

      const closed = await tx.populationOperationalEvent.updateMany({
        where: {
          id: event.id,
          organizationId,
          programId: program.id,
          status: PopulationOperationalEventStatus.ACTIVE,
        },
        data: {
          status: PopulationOperationalEventStatus.ENDED,
          endedAt: new Date(),
          endedByType: actor.type as CoroActorType,
          endedById: actor.id,
          closeReason: reason,
        },
      });
      if (closed.count !== 1) {
        const current = await tx.populationOperationalEvent.findFirst({
          where: { id: event.id, organizationId, programId: program.id },
          select: { status: true },
        });
        if (current?.status !== PopulationOperationalEventStatus.ENDED) {
          throw new ConflictException(
            'L’événement Population a changé pendant sa clôture',
          );
        }
      }
    });

    return this.getOperationalEventView(organizationId, program.id, eventId);
  }

  /**
   * Clôture une communication Population déjà diffusée.
   *
   * END ne modifie jamais son contenu, ses zones, son roster
   * ou ses preuves de livraison.
   *
   * La clôture reste possible après suspension ou désactivation
   * du programme : elle termine un événement historique existant
   * et ne constitue pas une nouvelle opération de diffusion.
   */
  async endAlert(
    buildingId: string,
    alertId: string,
    actor?: { type: string; id: string },
  ) {
    const { alert, program } =
      await this.getPopulationAlertHistoricalForBuilding(buildingId, alertId);

    if (alert.status === PopulationAlertStatus.ENDED) {
      return alert;
    }

    if (alert.status !== PopulationAlertStatus.ACTIVE) {
      throw new BadRequestException(
        'Seule une alerte ACTIVE peut être clôturée',
      );
    }

    const endedAt = new Date();

    const ended = await this.prisma.populationAlert.updateMany({
      where: {
        id: alert.id,
        programId: program.id,
        status: PopulationAlertStatus.ACTIVE,
      },
      data: {
        status: PopulationAlertStatus.ENDED,
        endedAt,
        ...(actor
          ? { endedByType: actor.type as any, endedById: actor.id }
          : {}),
      },
    });

    /*
     * Le compare-and-set peut perdre une course si une autre
     * requête vient de clôturer la même alerte.
     *
     * On relit alors l'état historique courant sans exiger que
     * le programme soit encore opérationnel.
     */
    if (ended.count !== 1) {
      const current = await this.getPopulationAlertHistoricalForBuilding(
        buildingId,
        alertId,
      );

      return current.alert;
    }

    const current = await this.getPopulationAlertHistoricalForBuilding(
      buildingId,
      alertId,
    );

    return current.alert;
  }

  /**
   * Annule une communication Population qui n'a pas encore
   * commencé sa diffusion.
   *
   * L'annulation est historique : l'alerte n'est jamais supprimée
   * et ses snapshots éventuels sont conservés.
   *
   * DRAFT / READY -> CANCELLED
   * CANCELLED     -> CANCELLED (idempotent)
   *
   * Dès que l'envoi a commencé, l'alerte ne peut plus être annulée.
   *
   * Comme pour END, l'annulation reste possible après suspension
   * ou désactivation du programme puisqu'elle ne constitue pas
   * une nouvelle opération de diffusion.
   */
  async cancelAlert(
    buildingId: string,
    alertId: string,
    actor?: { type: string; id: string },
  ) {
    const { alert, program } =
      await this.getPopulationAlertHistoricalForBuilding(buildingId, alertId);

    if (alert.status === PopulationAlertStatus.CANCELLED) {
      return alert;
    }

    if (
      alert.status !== PopulationAlertStatus.DRAFT &&
      alert.status !== PopulationAlertStatus.READY
    ) {
      throw new BadRequestException(
        'Seule une alerte DRAFT ou READY peut être annulée',
      );
    }

    const cancelledAt = new Date();

    const cancelled = await this.prisma.populationAlert.updateMany({
      where: {
        id: alert.id,
        programId: program.id,
        status: {
          in: [PopulationAlertStatus.DRAFT, PopulationAlertStatus.READY],
        },
      },
      data: {
        status: PopulationAlertStatus.CANCELLED,
        cancelledAt,
        ...(actor
          ? { cancelledByType: actor.type as any, cancelledById: actor.id }
          : {}),
      },
    });

    /*
     * Le compare-and-set protège contre deux annulations concurrentes
     * ou contre une transition d'état survenue entre la lecture
     * initiale et l'écriture.
     *
     * Dans tous les cas, on retourne l'état historique réellement
     * persisté sans exiger que le programme soit encore opérationnel.
     */
    if (cancelled.count !== 1) {
      const current = await this.getPopulationAlertHistoricalForBuilding(
        buildingId,
        alertId,
      );

      return current.alert;
    }

    const current = await this.getPopulationAlertHistoricalForBuilding(
      buildingId,
      alertId,
    );

    return current.alert;
  }

  /**
   * Modifie uniquement le contenu éditorial d'un brouillon.
   *
   * Une alerte READY ou plus avancée ne peut plus être
   * silencieusement modifiée.
   */
  async updateAlertDraft(
    buildingId: string,
    alertId: string,
    dto: UpdatePopulationAlertDraftDto,
  ) {
    const { alert } = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );

    if (alert.status !== PopulationAlertStatus.DRAFT) {
      throw new BadRequestException(
        'Seule une alerte DRAFT peut être modifiée',
      );
    }

    const data: {
      type?: typeof dto.type;
      titleFR?: string;
      titleEN?: string | null;
      messageFR?: string;
      messageEN?: string | null;
      instructionFR?: string | null;
      instructionEN?: string | null;
    } = {};

    if (dto.type !== undefined) {
      /*
       * Dès qu'une communication appartient à un incident,
       * son rôle dans la chronologie devient immuable.
       *
       * Cela protège aussi bien l'EMERGENCY initial que
       * les UPDATE et le ALL_CLEAR.
       */
      if (alert.incidentEventId && dto.type !== alert.type) {
        throw new BadRequestException(
          'Le type d’une communication rattachée à un incident ne peut pas être modifié',
        );
      }

      data.type = dto.type;
    }

    if (dto.titleFR !== undefined) {
      const value = dto.titleFR.trim();

      if (!value) {
        throw new BadRequestException(
          'Le titre français ne peut pas être vide',
        );
      }

      data.titleFR = value;
    }

    if (dto.titleEN !== undefined) {
      data.titleEN = dto.titleEN.trim() || null;
    }

    if (dto.messageFR !== undefined) {
      const value = dto.messageFR.trim();

      if (!value) {
        throw new BadRequestException(
          'Le message français ne peut pas être vide',
        );
      }

      data.messageFR = value;
    }

    if (dto.messageEN !== undefined) {
      data.messageEN = dto.messageEN.trim() || null;
    }

    if (dto.instructionFR !== undefined) {
      data.instructionFR = dto.instructionFR.trim() || null;
    }

    if (dto.instructionEN !== undefined) {
      data.instructionEN = dto.instructionEN.trim() || null;
    }

    if (Object.keys(data).length === 0) {
      return alert;
    }

    return this.prisma.populationAlert.update({
      where: {
        id: alert.id,
      },
      data,
      include: {
        zones: {
          orderBy: {
            zoneCodeSnapshot: 'asc',
          },
        },
      },
    });
  }

  /**
   * Recalcule le ciblage d'un brouillon à partir de l'état
   * courant du scénario, des zones et des abonnés.
   *
   * Les anciens snapshots de zones sont remplacés atomiquement.
   */
  async refreshAlertDraftTargeting(buildingId: string, alertId: string) {
    const { alert } = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );

    if (alert.status !== PopulationAlertStatus.DRAFT) {
      throw new BadRequestException(
        'Le ciblage ne peut être recalculé que pour une alerte DRAFT',
      );
    }

    if (!alert.emergencyScenarioId) {
      throw new BadRequestException(
        'Cette alerte n’est liée à aucun scénario RUE',
      );
    }

    const targeting = await this.calculateScenarioPopulationTargeting(
      buildingId,
      alert.emergencyScenarioId,
      this.directionalSelectionFromSnapshot(alert.contextSnapshot),
    );

    const allClearHistoricalRoster =
      alert.type === PopulationAlertType.ALL_CLEAR && alert.operationalEventId
        ? await this.getAllClearHistoricalRoster(
            alert.programId,
            alert.operationalEventId,
            alert.id,
          )
        : null;
    const allClearTargeting = allClearHistoricalRoster
      ? this.buildAllClearTargetingSnapshot(
          targeting.targetedSubscriberIds,
          allClearHistoricalRoster.keys(),
        )
      : null;

    const calculatedAt = new Date();

    const contextSnapshot = {
      snapshotVersion: 1,

      directionalTargeting: targeting.directionalPlanning,

      building: {
        id: targeting.building.id,
        name: targeting.building.name,
        address: targeting.building.address,
        city: targeting.building.city,
        province: targeting.building.province,
        latitude: targeting.building.latitude,
        longitude: targeting.building.longitude,
      },

      scenario: {
        id: targeting.scenario.id,
        nameFR: targeting.scenario.nameFR,
        nameEN: targeting.scenario.nameEN,
        scientificGovernance: targeting.scenario.scientificGovernance,
      },

      population: targeting.population,

      targeting: {
        zoneCount: targeting.zones.length,
        calculatedAt: calculatedAt.toISOString(),
        ...(allClearTargeting ?? {}),
      },

      ...(alert.operationalEventId
        ? {
            communication: {
              operationalEventId: alert.operationalEventId,
              incidentEventId: alert.incidentEventId,
              cycleSequence: alert.cycleSequence,
              type: alert.type,
            },
          }
        : {}),
    };

    return this.prisma.$transaction(async (tx) => {
      const refreshClaim = await tx.populationAlert.updateMany({
        where: {
          id: alert.id,
          status: PopulationAlertStatus.DRAFT,
          updatedAt: alert.updatedAt,
        },
        data: { contextSnapshot },
      });
      if (refreshClaim.count !== 1) {
        throw new ConflictException(
          'Le brouillon a été modifié par un autre opérateur',
        );
      }

      await tx.populationAlertZone.deleteMany({
        where: {
          alertId: alert.id,
        },
      });

      if (targeting.zones.length > 0) {
        await tx.populationAlertZone.createMany({
          data: targeting.zones.map((zone) => ({
            alertId: alert.id,
            impactZoneId: zone.id,

            zoneCodeSnapshot: zone.code,
            zoneNameFRSnapshot: zone.nameFR,
            zoneNameENSnapshot: zone.nameEN,

            geometrySnapshot:
              zone.geometry === null
                ? Prisma.JsonNull
                : (zone.geometry as Prisma.InputJsonValue),

            maxDistanceKmSnapshot: zone.maxDistanceKm,

            protectiveActionSnapshot: zone.protectiveAction,

            instructionFRSnapshot: zone.instructionFR,

            instructionENSnapshot: zone.instructionEN,

            targetedSubscriberCount: zone.targetCount,
          })),
        });
      }

      return tx.populationAlert.findUnique({
        where: {
          id: alert.id,
        },
        include: {
          zones: {
            orderBy: {
              zoneCodeSnapshot: 'asc',
            },
          },
        },
      });
    });
  }

  /**
   * Fige un brouillon comme READY.
   *
   * READY signifie que le contenu et le ciblage ont été
   * recalculés et sont prêts pour le workflow humain
   * d'approbation du Lot 7.
   *
   * READY ne signifie pas APPROUVÉ.
   */
  async markAlertDraftReady(
    buildingId: string,
    alertId: string,
    actor?: { type: string; id: string },
  ) {
    const { alert } = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );

    if (alert.status === PopulationAlertStatus.READY) {
      return alert;
    }

    if (alert.status !== PopulationAlertStatus.DRAFT) {
      throw new BadRequestException(
        'Seule une alerte DRAFT peut passer à READY',
      );
    }

    if (!alert.titleFR?.trim()) {
      throw new BadRequestException('Le titre français est requis');
    }

    if (!alert.messageFR?.trim()) {
      throw new BadRequestException('Le message français est requis');
    }

    if (!alert.emergencyScenarioId) {
      throw new BadRequestException('Un scénario RUE est requis');
    }

    /*
     * Le ciblage est recalculé immédiatement avant READY.
     * On ne se contente jamais du snapshot potentiellement
     * ancien créé avec le brouillon.
     */
    let refreshedAlert;
    try {
      refreshedAlert = await this.refreshAlertDraftTargeting(
        buildingId,
        alert.id,
      );
    } catch (error) {
      if (error instanceof ConflictException) {
        const current = await this.getPopulationAlertForBuilding(
          buildingId,
          alert.id,
        );
        if (current.alert.status === PopulationAlertStatus.READY) {
          return current.alert;
        }
      }
      throw error;
    }

    const readyAt = new Date();
    const ready = await this.prisma.populationAlert.updateMany({
      where: {
        id: alert.id,
        status: PopulationAlertStatus.DRAFT,
        updatedAt: refreshedAlert!.updatedAt,
      },
      data: {
        status: PopulationAlertStatus.READY,
        ...(actor
          ? {
              readyAt,
              readyByType: actor.type as any,
              readyById: actor.id,
            }
          : {}),
      },
    });

    if (ready.count === 1) {
      return {
        ...refreshedAlert!,
        status: PopulationAlertStatus.READY,
        ...(actor
          ? {
              readyAt,
              readyByType: actor.type as any,
              readyById: actor.id,
            }
          : {}),
      };
    }

    const current = await this.getPopulationAlertForBuilding(
      buildingId,
      alert.id,
    );
    if (current.alert.status !== PopulationAlertStatus.READY) {
      throw new ConflictException(
        'Le brouillon a été modifié par un autre opérateur',
      );
    }
    return current.alert;
  }

  /**
   * Approuve humainement une alerte READY.
   *
   * L'approbation ne déclenche aucune diffusion et ne crée
   * aucune PopulationAlertDelivery.
   *
   * L'identité de l'approbateur est fournie par la couche
   * authentifiée du portail client, jamais par le DTO public.
   */
  async approveAlert(
    buildingId: string,
    alertId: string,
    actor: {
      type: string;
      id: string;
    },
    options: {
      /**
       * Envoi rapide : messages prévalidés à froid par une autre personne.
       * En double contrôle, cette approbation préalable tient lieu de
       * deuxième regard (le texte envoyé est exactement celui approuvé).
       */
      prevalidatedBy?: { type: string; id: string } | null;
    } = {},
  ) {
    const { alert, program } = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );

    if (alert.status !== PopulationAlertStatus.READY) {
      throw new BadRequestException(
        'Seule une alerte READY peut être approuvée',
      );
    }

    /*
     * Approbation déjà enregistrée :
     * comportement idempotent.
     *
     * On ne remplace jamais silencieusement l'identité
     * de la personne ayant approuvé l'alerte.
     */
    if (alert.approvedAt) {
      return alert;
    }

    const prevalidatedByOther = Boolean(
      options.prevalidatedBy &&
      !(
        options.prevalidatedBy.type === actor.type &&
        options.prevalidatedBy.id === actor.id
      ),
    );
    if (
      program.governanceMode === PopulationGovernanceMode.DUAL_CONTROL &&
      alert.createdByType === actor.type &&
      alert.createdById === actor.id &&
      !prevalidatedByOther
    ) {
      throw new BadRequestException(
        'Le createur ne peut pas approuver cette alerte en mode double controle',
      );
    }

    const approvedAt = new Date();

    const approved = await this.prisma.populationAlert.updateMany({
      where: {
        id: alert.id,
        status: PopulationAlertStatus.READY,
        approvedAt: null,
      },
      data: {
        approvedByType: actor.type as any,
        approvedById: actor.id,
        approvedAt,
      },
    });

    if (approved.count === 1) {
      return {
        ...alert,
        approvedByType: actor.type as any,
        approvedById: actor.id,
        approvedAt,
      };
    }

    const current = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );
    if (approved.count !== 1 && !current.alert.approvedAt) {
      throw new BadRequestException('Impossible de confirmer approbation');
    }
    return current.alert;
  }

  /**
   * Fige les destinataires d'une alerte Population approuvée.
   *
   * Cette opération crée uniquement des PopulationAlertDelivery
   * QUEUED. Aucun fournisseur SMS/email n'est appelé ici.
   *
   * Le ciblage géographique repose exclusivement sur les snapshots
   * approuvés de l'alerte, jamais sur la configuration RUE courante.
   */
  async freezeAlertRecipients(
    buildingId: string,
    alertId: string,
    actor?: { type: string; id: string },
  ) {
    const { alert, program } = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );

    if (alert.status !== PopulationAlertStatus.READY) {
      throw new BadRequestException(
        'Seule une alerte READY peut figer ses destinataires',
      );
    }

    if (!alert.approvedAt || !alert.approvedByType || !alert.approvedById) {
      throw new BadRequestException(
        'L’alerte doit être approuvée avant de figer les destinataires',
      );
    }

    /*
     * Un freeze déjà effectué est immuable.
     *
     * On ne relit ni les abonnés, ni leur localisation,
     * ni les zones pour recalculer le roster.
     */
    if (program.deliveryMode === PopulationDeliveryMode.LIVE) {
      if ((alert.institutionTargets ?? []).length > 0) {
        throw new BadRequestException(
          'La diffusion LIVE vers des établissements exige une politique institutionnelle approuvée',
        );
      }
      const scientificBlockingReasons =
        await this.getLiveScientificGovernanceBlockingReasons(alert);
      if (scientificBlockingReasons.length > 0) {
        throw new BadRequestException({
          message:
            'La gouvernance scientifique courante ne permet pas de figer les destinataires LIVE',
          blockingReasons: scientificBlockingReasons,
        });
      }
    }

    if (alert.recipientsFrozenAt) {
      const frozenDeliveries =
        await this.prisma.populationAlertDelivery.findMany({
          where: {
            alertId: alert.id,
          },
          select: {
            id: true,
            channel: true,
            status: true,
            language: true,
            queuedAt: true,
            sentAt: true,
            deliveredAt: true,
            failedAt: true,
          },
          orderBy: [{ channel: 'asc' }, { queuedAt: 'asc' }],
        });

      const frozenSubscriberCount =
        await this.prisma.populationAlertDelivery.findMany({
          where: {
            alertId: alert.id,
            subscriberId: {
              not: null,
            },
          },
          select: {
            subscriberId: true,
          },
          distinct: ['subscriberId'],
        });

      return {
        alertId: alert.id,
        status: alert.status,
        approvedAt: alert.approvedAt,
        recipientsFrozenAt: alert.recipientsFrozenAt,
        deliveryMode: alert.deliveryModeSnapshot,
        targeting: {
          subscriberCount: frozenSubscriberCount.length,
          deliveryCount: frozenDeliveries.length,
          smsDeliveryCount: frozenDeliveries.filter(
            (delivery) => delivery.channel === PopulationAlertChannel.SMS,
          ).length,
          emailDeliveryCount: frozenDeliveries.filter(
            (delivery) => delivery.channel === PopulationAlertChannel.EMAIL,
          ).length,
          deliverableCount: frozenDeliveries.filter(
            (delivery) => delivery.status === PopulationDeliveryStatus.QUEUED,
          ).length,
          deliverableSmsCount: frozenDeliveries.filter(
            (delivery) =>
              delivery.status === PopulationDeliveryStatus.QUEUED &&
              delivery.channel === PopulationAlertChannel.SMS,
          ).length,
          deliverableEmailCount: frozenDeliveries.filter(
            (delivery) =>
              delivery.status === PopulationDeliveryStatus.QUEUED &&
              delivery.channel === PopulationAlertChannel.EMAIL,
          ).length,
          suppressedCount: frozenDeliveries.filter(
            (delivery) =>
              delivery.status === PopulationDeliveryStatus.SUPPRESSED,
          ).length,
        },
        deliveries: frozenDeliveries,
      };
    }

    const isEventAllClear =
      alert.type === PopulationAlertType.ALL_CLEAR &&
      Boolean(alert.operationalEventId);
    const historicalRoster = isEventAllClear
      ? await this.getAllClearHistoricalRoster(
          program.id,
          alert.operationalEventId!,
          alert.id,
        )
      : new Map<string, Set<PopulationAlertChannel>>();

    const subscribers = await this.prisma.populationSubscriber.findMany({
      where: {
        programId: program.id,
        ...(isEventAllClear
          ? {
              OR: [
                { status: PopulationSubscriberStatus.ACTIVE },
                { id: { in: [...historicalRoster.keys()] } },
              ],
            }
          : { status: PopulationSubscriberStatus.ACTIVE }),
      },
      select: {
        id: true,
        status: true,
        preferredLanguage: true,
        phone: true,
        phoneCanonical: true,
        email: true,
        smsEnabled: true,
        emailEnabled: true,
        latitude: true,
        longitude: true,
        isSynthetic: true,
      },
    });

    const contextSnapshot =
      alert.contextSnapshot &&
      typeof alert.contextSnapshot === 'object' &&
      !Array.isArray(alert.contextSnapshot)
        ? (alert.contextSnapshot as Record<string, any>)
        : null;

    const buildingSnapshot =
      contextSnapshot?.building && typeof contextSnapshot.building === 'object'
        ? contextSnapshot.building
        : null;

    const referenceLatitude =
      typeof buildingSnapshot?.latitude === 'number'
        ? buildingSnapshot.latitude
        : null;

    const referenceLongitude =
      typeof buildingSnapshot?.longitude === 'number'
        ? buildingSnapshot.longitude
        : null;

    const directionalSelection =
      this.directionalSelectionFromSnapshot(contextSnapshot);

    const currentZoneSubscriberIds = new Set<string>();

    for (const subscriber of subscribers) {
      if (
        (isEventAllClear &&
          subscriber.status !== PopulationSubscriberStatus.ACTIVE) ||
        subscriber.latitude === null ||
        subscriber.longitude === null ||
        !Number.isFinite(subscriber.latitude) ||
        !Number.isFinite(subscriber.longitude)
      ) {
        continue;
      }

      const isTargeted = alert.zones.some((zone) => {
        const insideZone =
          this.populationGeospatialService.isPointInsideImpactZone({
            latitude: subscriber.latitude!,
            longitude: subscriber.longitude!,
            geometry: zone.geometrySnapshot,
            maxDistanceKm: zone.maxDistanceKmSnapshot,
            referenceLatitude,
            referenceLongitude,
          });

        if (!insideZone) return false;

        if (
          directionalSelection.targetingMode !==
            PopulationTargetingMode.DIRECTIONAL ||
          !directionalSelection.propagationDirection ||
          zone.geometrySnapshot !== null ||
          zone.maxDistanceKmSnapshot === null ||
          referenceLatitude === null ||
          referenceLongitude === null
        ) {
          return true;
        }

        return this.populationGeospatialService.isPointInsideDirectionalSector({
          latitude: subscriber.latitude!,
          longitude: subscriber.longitude!,
          referenceLatitude,
          referenceLongitude,
          maxDistanceKm: zone.maxDistanceKmSnapshot,
          propagationDirection: directionalSelection.propagationDirection,
          includeAdjacentSectors:
            directionalSelection.includeAdjacentSectors !== false,
        });
      });

      if (isTargeted) {
        currentZoneSubscriberIds.add(subscriber.id);
      }
    }

    const targetedSubscriberIds = new Set([
      ...historicalRoster.keys(),
      ...currentZoneSubscriberIds,
    ]);

    const targetedSubscribers = subscribers.filter((subscriber) =>
      targetedSubscriberIds.has(subscriber.id),
    );

    const deliveries: Array<{
      idempotencyKey: string;
      alertId: string;
      subscriberId: string | null;
      institutionTargetId: string | null;
      channel: PopulationAlertChannel;
      status: PopulationDeliveryStatus;
      suppressionReason: PopulationDeliverySuppressionReason | null;
      providerIdempotencyKey: string | null;
      language: PopulationPreferredLanguage;
      messageSnapshot: string;
      destinationSnapshot: string | null;
      priorityDistanceM?: number | null;
    }> = [];

    // Les plus proches du site reçoivent l'alerte en premier.
    const distanceFromSiteM = (subscriber: {
      latitude: number | null;
      longitude: number | null;
    }) =>
      referenceLatitude === null ||
      referenceLongitude === null ||
      subscriber.latitude === null ||
      subscriber.longitude === null
        ? null
        : Math.round(
            haversineKm(
              referenceLatitude,
              referenceLongitude,
              subscriber.latitude,
              subscriber.longitude,
            ) * 1000,
          );

    for (const subscriber of targetedSubscribers) {
      const language =
        subscriber.preferredLanguage === PopulationPreferredLanguage.EN &&
        alert.messageEN?.trim()
          ? PopulationPreferredLanguage.EN
          : PopulationPreferredLanguage.FR;

      const messageSnapshot =
        language === PopulationPreferredLanguage.EN
          ? alert.messageEN!.trim()
          : alert.messageFR.trim();
      // SMS : titre + consigne, alphabet GSM (1 segment visé) — voir sms-text.ts.
      const smsSnapshot = composeAlertSms(
        language === PopulationPreferredLanguage.EN
          ? {
              title: alert.titleEN?.trim() || alert.titleFR,
              instruction: alert.instructionEN?.trim() || alert.instructionFR,
              message: alert.messageEN,
            }
          : {
              title: alert.titleFR,
              instruction: alert.instructionFR,
              message: alert.messageFR,
            },
      );

      const historicalChannels =
        historicalRoster.get(subscriber.id) ??
        new Set<PopulationAlertChannel>();
      const candidateChannels = new Set<PopulationAlertChannel>();
      if (isEventAllClear) {
        if (
          this.canReceiveSms(program, subscriber) ||
          historicalChannels.has(PopulationAlertChannel.SMS)
        ) {
          candidateChannels.add(PopulationAlertChannel.SMS);
        }
        if (
          this.canReceiveEmail(program, subscriber) ||
          historicalChannels.has(PopulationAlertChannel.EMAIL)
        ) {
          candidateChannels.add(PopulationAlertChannel.EMAIL);
        }
      } else {
        if (this.canReceiveSms(program, subscriber)) {
          candidateChannels.add(PopulationAlertChannel.SMS);
        }
        if (this.canReceiveEmail(program, subscriber)) {
          candidateChannels.add(PopulationAlertChannel.EMAIL);
        }
      }

      for (const channel of candidateChannels) {
        const channelEnabled =
          channel === PopulationAlertChannel.SMS
            ? this.canReceiveSms(program, subscriber)
            : this.canReceiveEmail(program, subscriber);
        const destination =
          channel === PopulationAlertChannel.SMS
            ? this.smsDestination(subscriber)
            : subscriber.email;
        const suppressionReason =
          program.deliveryMode === PopulationDeliveryMode.SANDBOX
            ? PopulationDeliverySuppressionReason.SANDBOX_MODE
            : isEventAllClear &&
                subscriber.status !== PopulationSubscriberStatus.ACTIVE
              ? PopulationDeliverySuppressionReason.SUBSCRIBER_INACTIVE
              : subscriber.isSynthetic
                ? PopulationDeliverySuppressionReason.SYNTHETIC_RECIPIENT
                : !channelEnabled
                  ? PopulationDeliverySuppressionReason.CHANNEL_DISABLED
                  : null;
        const deliveryStatus = suppressionReason
          ? PopulationDeliveryStatus.SUPPRESSED
          : PopulationDeliveryStatus.QUEUED;

        deliveries.push({
          idempotencyKey: `${alert.id}:${subscriber.id}:${channel}`,
          alertId: alert.id,
          subscriberId: subscriber.id,
          institutionTargetId: null,
          channel,
          status: deliveryStatus,
          suppressionReason,
          providerIdempotencyKey:
            deliveryStatus === PopulationDeliveryStatus.QUEUED &&
            channel === PopulationAlertChannel.EMAIL
              ? randomUUID()
              : null,
          language,
          messageSnapshot:
            channel === PopulationAlertChannel.SMS
              ? smsSnapshot
              : messageSnapshot,
          destinationSnapshot:
            deliveryStatus === PopulationDeliveryStatus.QUEUED
              ? destination
              : null,
          priorityDistanceM: distanceFromSiteM(subscriber),
        });
      }
    }

    for (const target of alert.institutionTargets ?? []) {
      const channels: Array<{
        channel: PopulationAlertChannel;
        destination: string;
      }> = [];
      if (target.phoneSnapshot?.trim()) {
        channels.push({
          channel: PopulationAlertChannel.SMS,
          destination: target.phoneSnapshot.trim(),
        });
      }
      if (target.emailSnapshot?.trim()) {
        channels.push({
          channel: PopulationAlertChannel.EMAIL,
          destination: target.emailSnapshot.trim().toLowerCase(),
        });
      }

      for (const { channel } of channels) {
        deliveries.push({
          idempotencyKey: `${alert.id}:institution:${target.id}:${channel}`,
          alertId: alert.id,
          subscriberId: null,
          institutionTargetId: target.id,
          channel,
          status: PopulationDeliveryStatus.SUPPRESSED,
          suppressionReason: PopulationDeliverySuppressionReason.SANDBOX_MODE,
          providerIdempotencyKey: null,
          language: PopulationPreferredLanguage.FR,
          messageSnapshot:
            channel === PopulationAlertChannel.SMS
              ? composeAlertSms({
                  title: alert.titleFR,
                  instruction: alert.instructionFR,
                  message: alert.messageFR,
                })
              : alert.messageFR.trim(),
          destinationSnapshot: null,
        });
      }
    }

    const controlledPreparation =
      program.deliveryMode === PopulationDeliveryMode.LIVE
        ? await this.controlledLiveTestGuard(
            { buildingId, program, alert },
            'PREPARE',
            deliveries,
          )
        : { prepared: false };

    for (const channel of new Set(
      deliveries
        .filter(
          (delivery) => delivery.status === PopulationDeliveryStatus.QUEUED,
        )
        .map((delivery) => delivery.channel),
    )) {
      this.assertCampaignChannelReady(channel, controlledPreparation.prepared);
    }

    const deliverableSubscriberIds = new Set(
      deliveries
        .filter(
          (delivery) => delivery.status === PopulationDeliveryStatus.QUEUED,
        )
        .map((delivery) => delivery.subscriberId),
    );
    const suppressedSubscriberIds = new Set(
      deliveries
        .filter(
          (delivery) => delivery.status === PopulationDeliveryStatus.SUPPRESSED,
        )
        .map((delivery) => delivery.subscriberId),
    );
    const allClearFreezeTargeting = isEventAllClear
      ? {
          ...this.buildAllClearTargetingSnapshot(
            currentZoneSubscriberIds,
            historicalRoster.keys(),
          ),
          revalidatedAt: new Date().toISOString(),
          revalidationSuppressedSubscriberCount: suppressedSubscriberIds.size,
          deliverableSubscriberCount: deliverableSubscriberIds.size,
        }
      : null;

    const recipientsFrozenAt = new Date();

    /*
     * Le claim du freeze et la matérialisation du roster
     * forment une seule unité atomique.
     *
     * Si createMany échoue, recipientsFrozenAt est rollbacké.
     */
    const freezeResult = await this.prisma.$transaction(async (tx) => {
      const freezeClaim = await tx.populationAlert.updateMany({
        where: {
          id: alert.id,
          programId: program.id,
          status: PopulationAlertStatus.READY,
          recipientsFrozenAt: null,
        },
        data: {
          recipientsFrozenAt,
          ...(actor
            ? { frozenByType: actor.type as any, frozenById: actor.id }
            : {}),
          ...(program.deliveryMode
            ? { deliveryModeSnapshot: program.deliveryMode }
            : {}),
          ...(allClearFreezeTargeting
            ? {
                contextSnapshot: {
                  ...(contextSnapshot ?? {}),
                  targeting: {
                    ...(contextSnapshot?.targeting ?? {}),
                    ...allClearFreezeTargeting,
                  },
                },
              }
            : {}),
        },
      });

      /*
       * Un autre processus a déjà figé cette alerte.
       * Cette transaction ne doit alors rien créer.
       */
      if (freezeClaim.count !== 1) {
        return {
          claimed: false as const,
        };
      }

      if (deliveries.length > 0) {
        await tx.populationAlertDelivery.createMany({
          data: deliveries,
          skipDuplicates: true,
        });
      }

      return {
        claimed: true as const,
      };
    });

    /*
     * Si nous avons perdu la course, nous relisons uniquement
     * le roster déjà matérialisé par le processus gagnant.
     */
    if (!freezeResult.claimed) {
      const currentAlert = await this.prisma.populationAlert.findFirst({
        where: {
          id: alert.id,
          programId: program.id,
        },
        select: {
          recipientsFrozenAt: true,
          approvedAt: true,
          deliveryModeSnapshot: true,
        },
      });

      if (!currentAlert?.recipientsFrozenAt) {
        throw new Error('Impossible de confirmer le freeze des destinataires');
      }

      const frozenDeliveries =
        await this.prisma.populationAlertDelivery.findMany({
          where: {
            alertId: alert.id,
          },
          select: {
            id: true,
            channel: true,
            status: true,
            language: true,
            queuedAt: true,
            sentAt: true,
            deliveredAt: true,
            failedAt: true,
          },
          orderBy: [{ channel: 'asc' }, { queuedAt: 'asc' }],
        });

      const frozenSubscriberCount =
        await this.prisma.populationAlertDelivery.findMany({
          where: {
            alertId: alert.id,
            subscriberId: {
              not: null,
            },
          },
          select: {
            subscriberId: true,
          },
          distinct: ['subscriberId'],
        });

      return {
        alertId: alert.id,
        status: alert.status,
        approvedAt: currentAlert.approvedAt,
        recipientsFrozenAt: currentAlert.recipientsFrozenAt,
        deliveryMode: currentAlert.deliveryModeSnapshot,
        targeting: {
          subscriberCount: frozenSubscriberCount.length,
          deliveryCount: frozenDeliveries.length,
          smsDeliveryCount: frozenDeliveries.filter(
            (delivery) => delivery.channel === PopulationAlertChannel.SMS,
          ).length,
          emailDeliveryCount: frozenDeliveries.filter(
            (delivery) => delivery.channel === PopulationAlertChannel.EMAIL,
          ).length,
          deliverableCount: frozenDeliveries.filter(
            (delivery) => delivery.status === PopulationDeliveryStatus.QUEUED,
          ).length,
          deliverableSmsCount: frozenDeliveries.filter(
            (delivery) =>
              delivery.status === PopulationDeliveryStatus.QUEUED &&
              delivery.channel === PopulationAlertChannel.SMS,
          ).length,
          deliverableEmailCount: frozenDeliveries.filter(
            (delivery) =>
              delivery.status === PopulationDeliveryStatus.QUEUED &&
              delivery.channel === PopulationAlertChannel.EMAIL,
          ).length,
          suppressedCount: frozenDeliveries.filter(
            (delivery) =>
              delivery.status === PopulationDeliveryStatus.SUPPRESSED,
          ).length,
        },
        deliveries: frozenDeliveries,
      };
    }

    const frozenDeliveries = await this.prisma.populationAlertDelivery.findMany(
      {
        where: {
          alertId: alert.id,
        },
        select: {
          id: true,
          channel: true,
          status: true,
          language: true,
          queuedAt: true,
          sentAt: true,
          deliveredAt: true,
          failedAt: true,
        },
        orderBy: [{ channel: 'asc' }, { queuedAt: 'asc' }],
      },
    );

    return {
      alertId: alert.id,
      status: alert.status,
      approvedAt: alert.approvedAt,
      recipientsFrozenAt,
      deliveryMode: program.deliveryMode,
      targeting: {
        subscriberCount: targetedSubscriberIds.size,
        ...(allClearFreezeTargeting ?? {}),
        deliveryCount: frozenDeliveries.length,
        smsDeliveryCount: frozenDeliveries.filter(
          (delivery) => delivery.channel === PopulationAlertChannel.SMS,
        ).length,
        emailDeliveryCount: frozenDeliveries.filter(
          (delivery) => delivery.channel === PopulationAlertChannel.EMAIL,
        ).length,
        deliverableCount: frozenDeliveries.filter(
          (delivery) => delivery.status === PopulationDeliveryStatus.QUEUED,
        ).length,
        deliverableSmsCount: frozenDeliveries.filter(
          (delivery) =>
            delivery.status === PopulationDeliveryStatus.QUEUED &&
            delivery.channel === PopulationAlertChannel.SMS,
        ).length,
        deliverableEmailCount: frozenDeliveries.filter(
          (delivery) =>
            delivery.status === PopulationDeliveryStatus.QUEUED &&
            delivery.channel === PopulationAlertChannel.EMAIL,
        ).length,
        suppressedCount: frozenDeliveries.filter(
          (delivery) => delivery.status === PopulationDeliveryStatus.SUPPRESSED,
        ).length,
      },
      deliveries: frozenDeliveries,
    };
  }

  /**
   * Orchestre l'envoi initial d'une alerte Population.
   *
   * Conditions :
   * - l'alerte doit être READY;
   * - elle doit avoir été approuvée humainement;
   * - ses destinataires doivent avoir été figés;
   * - le roster figé doit contenir au moins une livraison.
   *
   * Un seul orchestrateur concurrent peut effectuer
   * READY -> SENDING.
   */
  private assertCampaignChannelReady(
    channel: PopulationAlertChannel,
    prepared = false,
  ) {
    // Only the scoped campaign guard can supply `prepared`; global readiness is
    // unchanged and ordinary SMS stays NOT_VALIDATED during commissioning.
    if (
      channel === PopulationAlertChannel.SMS &&
      prepared &&
      this.readiness.getReadiness().population.sms === 'NOT_VALIDATED'
    )
      return;
    this.readiness.assertAlertChannelReady(channel);
  }

  private async controlledLiveTestGuard(
    input: {
      buildingId: string;
      program: {
        id: string;
        governanceMode: PopulationGovernanceMode;
        status: PopulationProgramStatus;
        deliveryMode: PopulationDeliveryMode;
      };
      alert: {
        id: string;
        type: PopulationAlertType;
        titleFR: string;
        titleEN: string | null;
        createdByType: CoroActorType;
        createdById: string;
        approvedByType: CoroActorType | null;
        approvedById: string | null;
      };
    },
    stage: 'PREPARE' | 'TRANSPORT' = 'TRANSPORT',
    candidateDeliveries?: Array<{
      channel: PopulationAlertChannel;
      destinationSnapshot: string | null;
      subscriberId: string | null;
      messageSnapshot: string;
    }>,
  ) {
    const building = await this.prisma.building.findUnique({
      where: { id: input.buildingId },
      select: { organizationId: true },
    });
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    if (
      (input.program.id === POPULATION_CONTROLLED_LIVE_TEST_QA_PROGRAM_ID ||
        process.env.POPULATION_CONTROLLED_LIVE_TEST_ENABLED === 'true' ||
        process.env.POPULATION_CONTROLLED_LIVE_TEST_ALERT_ID) &&
      !this.controlledLiveTest
    ) {
      throw new ServiceUnavailableException(
        'POPULATION_CONTROLLED_LIVE_TEST_GUARD_UNAVAILABLE',
      );
    }
    if (
      !this.controlledLiveTest?.isConfiguredFor(
        building.organizationId,
        input.program.id,
        input.alert.id,
      )
    ) {
      return {
        prepared: false,
        enabled: false,
        destinations: [] as string[],
        cost: null as ControlledCampaignCostEstimate | null,
      };
    }
    if (
      input.program.status !== PopulationProgramStatus.ACTIVE ||
      input.program.deliveryMode !== PopulationDeliveryMode.LIVE
    ) {
      throw new ServiceUnavailableException(
        'CONTROLLED_TEST_PROGRAM_NOT_ACTIVE_LIVE',
      );
    }
    // Include the whole roster. A suppressed or failed extra delivery cannot be
    // hidden from the exact-cardinality check or the independent provider policy.
    const deliveries =
      candidateDeliveries ??
      (await this.prisma.populationAlertDelivery.findMany({
        where: { alertId: input.alert.id },
        select: {
          channel: true,
          destinationSnapshot: true,
          subscriberId: true,
          messageSnapshot: true,
        },
      }));
    const authorized = this.controlledLiveTest.assertCampaign(
      {
        organizationId: building.organizationId,
        programId: input.program.id,
        governanceMode: input.program.governanceMode,
        alert: input.alert,
        deliveries,
      },
      stage,
    );
    if (authorized !== true) {
      throw new ServiceUnavailableException(
        'CONTROLLED_TEST_CAMPAIGN_AUTHORITY_INVALID',
      );
    }
    return {
      prepared: true,
      cost: estimateControlledCampaignCost(deliveries),
      enabled:
        this.controlledLiveTest.isEnabledFor(
          building.organizationId,
          input.program.id,
        ) && process.env.POPULATION_CONTROLLED_LIVE_TEST_STOP === 'false',
      destinations: deliveries.map((delivery) =>
        this.controlledLiveTest!.mask(
          delivery.channel,
          delivery.destinationSnapshot!,
        ),
      ),
    };
  }

  async sendAlert(
    buildingId: string,
    alertId: string,
    actor?: { type: string; id: string },
  ) {
    const { alert, program } = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );

    /*
     * Une alerte déjà prise en charge ne doit jamais
     * déclencher une seconde diffusion.
     */
    if (alert.status !== PopulationAlertStatus.READY) {
      if (alert.status === PopulationAlertStatus.SENDING) {
        return this.resumeSendingAlert(buildingId, alert.id, program.id);
      }

      if (
        alert.status === PopulationAlertStatus.ACTIVE ||
        alert.status === PopulationAlertStatus.FAILED
      ) {
        return this.getAlert(buildingId, alertId);
      }

      throw new BadRequestException('Seule une alerte READY peut être envoyée');
    }

    if (!alert.approvedAt || !alert.approvedByType || !alert.approvedById) {
      throw new BadRequestException(
        'L’alerte doit être approuvée avant son envoi',
      );
    }

    if (!alert.recipientsFrozenAt) {
      throw new BadRequestException(
        'Les destinataires doivent être figés avant l’envoi',
      );
    }

    if (!alert.deliveryModeSnapshot) {
      throw new BadRequestException('Le mode de diffusion fige est absent');
    }

    let controlledTransport = { prepared: false };
    if (alert.deliveryModeSnapshot === PopulationDeliveryMode.LIVE) {
      await this.suppressInvalidFrozenDeliveries(alert.id);
      const preflight = await this.getAlertLivePreflight(buildingId, alert.id);
      if (!preflight.ready) {
        throw new BadRequestException({
          message: 'Le preflight LIVE ne permet pas la diffusion',
          preflight,
        });
      }
      controlledTransport = await this.controlledLiveTestGuard({
        buildingId,
        program,
        alert,
      });
    }

    if (
      program.governanceMode === PopulationGovernanceMode.DUAL_CONTROL &&
      alert.createdByType === alert.approvedByType &&
      alert.createdById === alert.approvedById
    ) {
      throw new BadRequestException(
        'La gouvernance double controle nest pas satisfaite',
      );
    }

    const deliveryCount = await this.prisma.populationAlertDelivery.count({
      where: {
        alertId: alert.id,
      },
    });

    if (deliveryCount === 0) {
      throw new BadRequestException(
        'Aucun destinataire figé pour cette alerte',
      );
    }

    const queuedCount = await this.prisma.populationAlertDelivery.count({
      where: { alertId: alert.id, status: PopulationDeliveryStatus.QUEUED },
    });

    if (
      alert.deliveryModeSnapshot === PopulationDeliveryMode.LIVE &&
      queuedCount === 0
    ) {
      throw new BadRequestException(
        'Aucune communication reelle admissible pour cette alerte',
      );
    }

    const frozenChannels = await this.prisma.populationAlertDelivery.findMany({
      where: {
        alertId: alert.id,
        status: PopulationDeliveryStatus.QUEUED,
      },
      select: {
        channel: true,
        destinationSnapshot: true,
        suppressionReason: true,
        subscriber: { select: { isSynthetic: true } },
      },
    });

    for (const delivery of frozenChannels) {
      if (
        !delivery.destinationSnapshot ||
        delivery.suppressionReason !== null ||
        delivery.subscriber?.isSynthetic
      ) {
        throw new BadRequestException(
          'Roster de diffusion incoherent ou non admissible',
        );
      }
      this.assertCampaignChannelReady(
        delivery.channel,
        controlledTransport.prepared,
      );
    }

    const sendingAt = new Date();

    /*
     * Compare-and-set atomique au niveau de l'alerte.
     *
     * Deux workers peuvent arriver ici simultanément,
     * mais un seul peut effectuer READY -> SENDING.
     */
    const alertClaim = await this.prisma.populationAlert.updateMany({
      where: {
        id: alert.id,
        programId: program.id,
        status: PopulationAlertStatus.READY,
        recipientsFrozenAt: {
          not: null,
        },
        approvedAt: {
          not: null,
        },
      },
      data: {
        status: PopulationAlertStatus.SENDING,
        sendingAt,
        ...(actor ? { sentByType: actor.type as any, sentById: actor.id } : {}),
      },
    });

    if (alertClaim.count !== 1) {
      return this.getAlert(buildingId, alertId);
    }

    if (alert.deliveryModeSnapshot === PopulationDeliveryMode.SANDBOX) {
      await this.prisma.populationAlert.updateMany({
        where: {
          id: alert.id,
          programId: program.id,
          status: PopulationAlertStatus.SENDING,
        },
        data: {
          status: PopulationAlertStatus.ACTIVE,
          activatedAt: new Date(),
        },
      });
      return this.getAlert(buildingId, alertId);
    }

    /*
     * Premier lot servi tout de suite, en parallèle et par proximité : les
     * inscrits les plus proches du site reçoivent l'alerte pendant la
     * requête. La suite part aussitôt en arrière-plan (le travailleur
     * reprend aussi la file toutes les 5 s).
     */
    const firstPass = await this.processSendingAlertBatch(
      buildingId,
      alert.id,
      program.id,
      POPULATION_DELIVERY_FIRST_BATCH_SIZE,
    );
    this.continueSendingInBackground(buildingId, alert.id, program.id);
    return firstPass;
  }

  async getAlertLivePreflight(buildingId: string, alertId: string) {
    const { alert, program } = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );
    const deliveries = await this.prisma.populationAlertDelivery.findMany({
      where: { alertId: alert.id },
      select: {
        channel: true,
        status: true,
        suppressionReason: true,
        nextAttemptAt: true,
        outcomeUnknownAt: true,
        subscriberId: true,
        subscriber: {
          select: {
            status: true,
            isSynthetic: true,
            smsEnabled: true,
            emailEnabled: true,
            phone: true,
            phoneCanonical: true,
            email: true,
          },
        },
      },
    });
    const deliverable = deliveries.filter(
      (delivery) => delivery.status === PopulationDeliveryStatus.QUEUED,
    );
    const blockingReasons: string[] = [];

    if (program.status !== PopulationProgramStatus.ACTIVE)
      blockingReasons.push('PROGRAM_NOT_ACTIVE');
    if (alert.status !== PopulationAlertStatus.READY)
      blockingReasons.push('ALERT_NOT_READY');
    if (!alert.approvedAt || !alert.approvedByType || !alert.approvedById)
      blockingReasons.push('ALERT_NOT_APPROVED');
    if (!alert.recipientsFrozenAt) blockingReasons.push('ROSTER_NOT_FROZEN');
    if (alert.deliveryModeSnapshot !== PopulationDeliveryMode.LIVE)
      blockingReasons.push('NOT_LIVE');
    blockingReasons.push(
      ...(await this.getLiveScientificGovernanceBlockingReasons(alert)),
    );
    if (deliverable.length === 0)
      blockingReasons.push('NO_DELIVERABLE_COMMUNICATION');

    let controlledTest = {
      prepared: false,
      enabled: false,
      cost: null as ControlledCampaignCostEstimate | null,
      destinations: [] as string[],
    };
    try {
      controlledTest = await this.controlledLiveTestGuard(
        {
          buildingId,
          program,
          alert,
        },
        'PREPARE',
      );
    } catch (error) {
      if (
        program.id === POPULATION_CONTROLLED_LIVE_TEST_QA_PROGRAM_ID ||
        process.env.POPULATION_CONTROLLED_LIVE_TEST_ALERT_ID === alert.id ||
        this.controlledLiveTest?.isConfiguredFor(
          (
            await this.prisma.building.findUnique({
              where: { id: buildingId },
              select: { organizationId: true },
            })
          )?.organizationId ?? '',
          program.id,
          alert.id,
        )
      ) {
        blockingReasons.push(
          error instanceof Error ? error.message : 'CONTROLLED_TEST_INVALID',
        );
      }
    }

    if (controlledTest.prepared) {
      if (process.env.POPULATION_CONTROLLED_LIVE_TEST_ENABLED !== 'true')
        blockingReasons.push('CONTROLLED_TEST_TRANSPORT_DISABLED');
      if (process.env.POPULATION_CONTROLLED_LIVE_TEST_STOP !== 'false')
        blockingReasons.push('POPULATION_CONTROLLED_LIVE_TEST_STOPPED');
    }

    for (const channel of new Set(deliverable.map((item) => item.channel))) {
      try {
        this.assertCampaignChannelReady(channel, controlledTest.prepared);
      } catch {
        blockingReasons.push(`${channel}_NOT_READY`);
      }
    }

    if (
      deliverable.some(
        (delivery) =>
          !delivery.subscriber ||
          delivery.subscriber.status !== PopulationSubscriberStatus.ACTIVE ||
          delivery.subscriber.isSynthetic ||
          (delivery.channel === PopulationAlertChannel.EMAIL &&
            (!delivery.subscriber.emailEnabled ||
              !delivery.subscriber.email)) ||
          (delivery.channel === PopulationAlertChannel.SMS &&
            (!delivery.subscriber.smsEnabled ||
              !this.smsDestination(delivery.subscriber))),
      )
    ) {
      blockingReasons.push('ROSTER_REVALIDATION_FAILED');
    }

    const retryPending = deliveries.filter(
      (delivery) =>
        delivery.status === PopulationDeliveryStatus.QUEUED &&
        delivery.nextAttemptAt,
    ).length;
    const reconciliation = deliveries.filter(
      (delivery) =>
        delivery.status === PopulationDeliveryStatus.SENDING &&
        delivery.outcomeUnknownAt,
    ).length;
    if (retryPending > 0) blockingReasons.push('RETRY_PENDING');
    if (reconciliation > 0) blockingReasons.push('RECONCILIATION_REQUIRED');

    return {
      ready: blockingReasons.length === 0,
      blockingReasons: [...new Set(blockingReasons)],
      mode: alert.deliveryModeSnapshot,
      targetedPeople: new Set(
        deliveries
          .map((delivery) => delivery.subscriberId)
          .filter((id): id is string => Boolean(id)),
      ).size,
      materialized: deliveries.length,
      deliverable: deliverable.length,
      email: deliverable.filter(
        (delivery) => delivery.channel === PopulationAlertChannel.EMAIL,
      ).length,
      sms: deliverable.filter(
        (delivery) => delivery.channel === PopulationAlertChannel.SMS,
      ).length,
      synthetic: deliveries.filter(
        (delivery) => delivery.subscriber?.isSynthetic,
      ).length,
      suppressed: deliveries.filter(
        (delivery) => delivery.status === PopulationDeliveryStatus.SUPPRESSED,
      ).length,
      retryPending,
      reconciliation,
      controlledTest,
    };
  }

  private async getLiveScientificGovernanceBlockingReasons(alert: {
    emergencyScenarioId: string | null;
    contextSnapshot: unknown;
    zones: Array<{ impactZoneId: string | null }>;
  }) {
    if (!alert.emergencyScenarioId) return ['SCIENTIFIC_SCENARIO_MISSING'];

    const context: Record<string, unknown> | null =
      alert.contextSnapshot &&
      typeof alert.contextSnapshot === 'object' &&
      !Array.isArray(alert.contextSnapshot)
        ? (alert.contextSnapshot as Record<string, unknown>)
        : null;
    const scenarioContext =
      context?.scenario &&
      typeof context.scenario === 'object' &&
      !Array.isArray(context.scenario)
        ? (context.scenario as Record<string, unknown>)
        : null;
    const snapshot =
      scenarioContext?.scientificGovernance &&
      typeof scenarioContext.scientificGovernance === 'object' &&
      !Array.isArray(scenarioContext.scientificGovernance)
        ? (scenarioContext.scientificGovernance as Record<string, unknown>)
        : null;
    if (!snapshot || typeof snapshot !== 'object') {
      return ['SCIENTIFIC_SNAPSHOT_MISSING'];
    }

    const scenario = await this.prisma.rueEmergencyScenario.findFirst({
      where: { id: alert.emergencyScenarioId, isActive: true },
      include: {
        dispersionSourceFile: {
          select: {
            id: true,
            version: true,
            visibility: true,
            status: true,
            lifecycleState: true,
            revokedAt: true,
            expiresAt: true,
            supersededEffectiveAt: true,
          },
        },
        impactZones: {
          where: {
            id: {
              in: alert.zones
                .map((zone) => zone.impactZoneId)
                .filter((id): id is string => Boolean(id)),
            },
          },
          select: {
            id: true,
            purpose: true,
            approvedForAlerting: true,
            updatedAt: true,
          },
        },
      },
    });
    if (!scenario) return ['SCIENTIFIC_SCENARIO_UNAVAILABLE'];

    const reasons: string[] = [];
    if (
      this.getDispersionBasisMissingFields(scenario).length > 0 ||
      !scenario.dispersionReviewedAt
    ) {
      reasons.push('SCIENTIFIC_BASIS_NOT_CURRENT');
    }
    if (
      snapshot.scenarioUpdatedAt !== scenario.updatedAt.toISOString() ||
      snapshot.dispersionReviewedAt !==
        scenario.dispersionReviewedAt?.toISOString() ||
      snapshot.sourceDocumentId !== scenario.dispersionSourceFile?.id ||
      snapshot.sourceDocumentVersion !== scenario.dispersionSourceFile?.version
    ) {
      reasons.push('SCIENTIFIC_SNAPSHOT_STALE');
    }

    const zoneSnapshots: unknown[] = Array.isArray(snapshot.zones)
      ? snapshot.zones
      : [];
    const currentZones = new Map(
      scenario.impactZones.map((zone) => [zone.id, zone]),
    );
    if (
      zoneSnapshots.length !== alert.zones.length ||
      zoneSnapshots.some((candidate) => {
        if (
          !candidate ||
          typeof candidate !== 'object' ||
          Array.isArray(candidate)
        ) {
          return true;
        }
        const zoneSnapshot = candidate as Record<string, unknown>;
        const current = currentZones.get(String(zoneSnapshot.id));
        return (
          !current ||
          current.purpose === RueImpactZonePurpose.MODELED_IMPACT ||
          !current.approvedForAlerting ||
          zoneSnapshot.updatedAt !== current.updatedAt.toISOString()
        );
      })
    ) {
      reasons.push('ALERTING_ZONE_GOVERNANCE_STALE');
    }
    return reasons;
  }

  private async suppressInvalidFrozenDeliveries(alertId: string) {
    const deliveries = await this.prisma.populationAlertDelivery.findMany({
      where: { alertId, status: PopulationDeliveryStatus.QUEUED },
      select: {
        id: true,
        channel: true,
        destinationSnapshot: true,
        subscriber: {
          select: {
            status: true,
            isSynthetic: true,
            smsEnabled: true,
            emailEnabled: true,
            phone: true,
            phoneCanonical: true,
            email: true,
          },
        },
      },
    });

    for (const delivery of deliveries) {
      let reason: PopulationDeliverySuppressionReason | null = null;
      const subscriber = delivery.subscriber;
      if (
        !subscriber ||
        subscriber.status !== PopulationSubscriberStatus.ACTIVE
      )
        reason = PopulationDeliverySuppressionReason.SUBSCRIBER_INACTIVE;
      else if (subscriber.isSynthetic)
        reason = PopulationDeliverySuppressionReason.SYNTHETIC_RECIPIENT;
      else if (
        (delivery.channel === PopulationAlertChannel.EMAIL &&
          !subscriber.emailEnabled) ||
        (delivery.channel === PopulationAlertChannel.SMS &&
          !subscriber.smsEnabled)
      )
        reason = PopulationDeliverySuppressionReason.CHANNEL_DISABLED;
      else {
        const current =
          delivery.channel === PopulationAlertChannel.EMAIL
            ? subscriber.email?.trim().toLowerCase()
            : this.smsDestination(subscriber);
        const frozen =
          delivery.channel === PopulationAlertChannel.EMAIL
            ? delivery.destinationSnapshot?.trim().toLowerCase()
            : delivery.destinationSnapshot;
        if (!current || current !== frozen)
          reason = PopulationDeliverySuppressionReason.DESTINATION_CHANGED;
      }
      if (!reason) continue;
      await this.prisma.populationAlertDelivery.updateMany({
        where: {
          id: delivery.id,
          alertId,
          status: PopulationDeliveryStatus.QUEUED,
        },
        data: {
          status: PopulationDeliveryStatus.SUPPRESSED,
          suppressionReason: reason,
          errorCode: reason,
          errorMessage: 'Livraison supprimée après revalidation LIVE',
        },
      });
    }
  }

  async processSendingAlertBatch(
    buildingId: string,
    alertId: string,
    programId: string,
    requestedBatchSize = POPULATION_DELIVERY_DEFAULT_BATCH_SIZE,
    options: {
      /**
       * Durée pendant laquelle le passage enchaîne les lots tant qu'il reste
       * des messages (travailleur, envoi en arrière-plan). 0 = un seul lot
       * (requête HTTP : l'utilisateur n'attend jamais tout l'envoi).
       */
      timeBudgetMs?: number;
    } = {},
  ) {
    const passDeadline = Date.now() + Math.max(0, options.timeBudgetMs ?? 0);
    const batchSize = Math.min(
      Math.max(Math.trunc(requestedBatchSize), 1),
      POPULATION_DELIVERY_MAX_BATCH_SIZE,
    );
    const { alert, program } = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );
    const controlledTransport =
      alert.deliveryModeSnapshot === PopulationDeliveryMode.LIVE
        ? await this.controlledLiveTestGuard({ buildingId, program, alert })
        : { prepared: false };
    const pendingChannels = await this.prisma.populationAlertDelivery.findMany({
      where: {
        alertId,
        status: {
          in: [
            PopulationDeliveryStatus.QUEUED,
            PopulationDeliveryStatus.SENDING,
          ],
        },
        suppressionReason: null,
      },
      select: { channel: true },
      distinct: ['channel'],
    });
    for (const delivery of pendingChannels) {
      this.assertCampaignChannelReady(
        delivery.channel,
        controlledTransport.prepared,
      );
    }

    await this.recoverExpiredDeliveryLeases(alertId);

    // Lots enchaînés tant qu'il reste des messages et que le budget le permet.
    for (;;) {
      const now = new Date();
      const queuedDeliveries =
        await this.prisma.populationAlertDelivery.findMany({
          where: {
            alertId,
            status: PopulationDeliveryStatus.QUEUED,
            attemptCount: { lt: POPULATION_DELIVERY_MAX_TOTAL_ATTEMPTS },
            OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
          },
          select: {
            id: true,
            channel: true,
            destinationSnapshot: true,
            suppressionReason: true,
            subscriber: { select: { isSynthetic: true } },
          },
          // Urgence : les plus proches du site d'abord, puis l'ordre d'arrivée.
          orderBy: [
            { priorityDistanceM: { sort: 'asc', nulls: 'last' } },
            { queuedAt: 'asc' },
          ],
          take: batchSize,
        });

      // Fail closed before any mutation, notably when an SMS transport is blocked.
      for (const delivery of queuedDeliveries) {
        if (
          !delivery.destinationSnapshot ||
          delivery.suppressionReason !== null ||
          delivery.subscriber?.isSynthetic
        ) {
          throw new BadRequestException(
            'Roster de diffusion incoherent ou non admissible',
          );
        }
        this.assertCampaignChannelReady(
          delivery.channel,
          controlledTransport.prepared,
        );
      }

      // Envois en parallèle (M7-02) : chaque livraison est réservée de façon
      // atomique, donc deux travailleurs ne l'envoient jamais deux fois.
      let cursor = 0;
      const worker = async () => {
        while (cursor < queuedDeliveries.length) {
          const delivery = queuedDeliveries[cursor++];
          try {
            const claim = await this.claimAlertDelivery(
              buildingId,
              alertId,
              delivery.id,
            );
            if (claim.claimed) {
              await this.dispatchAlertDelivery(
                buildingId,
                alertId,
                delivery.id,
              );
            }
          } catch {
            // Each delivery materializes its own controlled provider result.
          }
        }
      };
      await Promise.all(
        Array.from(
          {
            length: Math.min(
              populationDeliveryConcurrency(),
              queuedDeliveries.length,
            ),
          },
          worker,
        ),
      );

      if (queuedDeliveries.length < batchSize || Date.now() >= passDeadline)
        break;
    }

    return this.finalizeSendingAlert(buildingId, alertId, programId);
  }

  /**
   * Après le premier lot servi dans la requête, la suite de l'envoi part
   * tout de suite en arrière-plan (sans attendre le prochain passage du
   * travailleur). Les réservations atomiques empêchent tout doublon si le
   * travailleur traite la même alerte en parallèle.
   */
  private continueSendingInBackground(
    buildingId: string,
    alertId: string,
    programId: string,
  ) {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.POPULATION_DELIVERY_BACKGROUND === 'false'
    )
      return;
    setImmediate(() => {
      this.processSendingAlertBatch(
        buildingId,
        alertId,
        programId,
        POPULATION_DELIVERY_DEFAULT_BATCH_SIZE,
        {
          timeBudgetMs: POPULATION_DELIVERY_TICK_BUDGET_MS,
        },
      ).catch(() => {
        // Le travailleur reprend la file au passage suivant.
      });
    });
  }

  private async resumeSendingAlert(
    buildingId: string,
    alertId: string,
    programId: string,
  ) {
    return this.processSendingAlertBatch(buildingId, alertId, programId);
  }

  private async recoverExpiredDeliveryLeases(alertId: string) {
    const now = new Date();
    const expired = await this.prisma.populationAlertDelivery.findMany({
      where: {
        alertId,
        status: PopulationDeliveryStatus.SENDING,
        outcomeUnknownAt: null,
        leaseExpiresAt: { lte: now },
      },
      select: {
        id: true,
        claimedAt: true,
        providerCallStartedAt: true,
      },
    });

    for (const delivery of expired) {
      const providerMayHaveStarted = Boolean(delivery.providerCallStartedAt);

      await this.prisma.populationAlertDelivery.updateMany({
        where: {
          id: delivery.id,
          alertId,
          status: PopulationDeliveryStatus.SENDING,
          claimedAt: delivery.claimedAt,
          outcomeUnknownAt: null,
        },
        data: providerMayHaveStarted
          ? {
              outcomeUnknownAt: now,
              leaseExpiresAt: null,
              errorCode: 'PROVIDER_OUTCOME_UNKNOWN_AFTER_LEASE',
              errorMessage: 'Résultat fournisseur à réconcilier',
            }
          : {
              status: PopulationDeliveryStatus.QUEUED,
              claimedAt: null,
              leaseExpiresAt: null,
              nextAttemptAt: null,
            },
      });
    }
  }

  private async finalizeSendingAlert(
    buildingId: string,
    alertId: string,
    programId: string,
  ) {
    const deliverySummary = await this.prisma.populationAlertDelivery.groupBy({
      by: ['status'],
      where: { alertId },
      _count: { _all: true },
    });
    const countByStatus = new Map<PopulationDeliveryStatus, number>();
    for (const row of deliverySummary)
      countByStatus.set(row.status, row._count._all);

    const successfulCount =
      (countByStatus.get(PopulationDeliveryStatus.SENT) ?? 0) +
      (countByStatus.get(PopulationDeliveryStatus.DELIVERED) ?? 0);
    const pendingCount =
      (countByStatus.get(PopulationDeliveryStatus.QUEUED) ?? 0) +
      (countByStatus.get(PopulationDeliveryStatus.SENDING) ?? 0);

    if (pendingCount === 0 && successfulCount > 0) {
      await this.prisma.populationAlert.updateMany({
        where: {
          id: alertId,
          programId,
          status: PopulationAlertStatus.SENDING,
        },
        data: { status: PopulationAlertStatus.ACTIVE, activatedAt: new Date() },
      });
    } else if (pendingCount === 0) {
      await this.prisma.populationAlert.updateMany({
        where: {
          id: alertId,
          programId,
          status: PopulationAlertStatus.SENDING,
        },
        data: { status: PopulationAlertStatus.FAILED },
      });
    }

    return this.getAlert(buildingId, alertId);
  }

  /**
   * Tente de réserver atomiquement une livraison QUEUED
   * pour un worker de diffusion.
   *
   * Un seul appel concurrent peut effectuer la transition
   * QUEUED -> SENDING.
   *
   * Aucun fournisseur SMS/email n'est appelé ici.
   */
  async claimAlertDelivery(
    buildingId: string,
    alertId: string,
    deliveryId: string,
  ) {
    const { alert } = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );

    if (alert.status !== PopulationAlertStatus.SENDING) {
      throw new BadRequestException(
        'Les livraisons ne peuvent être réclamées que pour une alerte SENDING',
      );
    }

    if (!alert.approvedAt || !alert.approvedByType || !alert.approvedById) {
      throw new BadRequestException(
        'L’alerte doit être approuvée avant toute diffusion',
      );
    }

    /*
     * Sécurité importante :
     *
     * updateMany produit ici un compare-and-set atomique.
     *
     * Seul un delivery :
     * - appartenant à cette alerte
     * - encore QUEUED
     *
     * peut passer à SENDING.
     */
    const claimedAt = new Date();
    const leaseExpiresAt = new Date(
      claimedAt.getTime() + POPULATION_DELIVERY_LEASE_MS,
    );
    const claim = await this.prisma.populationAlertDelivery.updateMany({
      where: {
        id: deliveryId,
        alertId: alert.id,
        status: PopulationDeliveryStatus.QUEUED,
        attemptCount: { lt: POPULATION_DELIVERY_MAX_TOTAL_ATTEMPTS },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: claimedAt } }],
      },
      data: {
        status: PopulationDeliveryStatus.SENDING,
        claimedAt,
        leaseExpiresAt,
      },
    });

    if (claim.count !== 1) {
      return {
        claimed: false,
        delivery: null,
      };
    }

    const delivery = await this.prisma.populationAlertDelivery.findFirst({
      where: {
        id: deliveryId,
        alertId: alert.id,
        status: PopulationDeliveryStatus.SENDING,
      },
      select: {
        id: true,
        idempotencyKey: true,
        channel: true,
        status: true,
        language: true,
        messageSnapshot: true,
        destinationSnapshot: true,
        suppressionReason: true,
        providerIdempotencyKey: true,
        attemptCount: true,
        claimedAt: true,
        leaseExpiresAt: true,
        outcomeUnknownAt: true,
        subscriber: {
          select: {
            status: true,
            isSynthetic: true,
            smsEnabled: true,
            emailEnabled: true,
            phone: true,
            phoneCanonical: true,
            email: true,
          },
        },
        queuedAt: true,
      },
    });

    if (!delivery) {
      throw new Error(
        'La livraison réclamée est introuvable après le claim atomique',
      );
    }

    /*
     * Cette méthode est interne au moteur de diffusion.
     * Contrairement à freezeAlertRecipients(), elle retourne
     * destinationSnapshot parce que 7C.2 devra réellement
     * remettre cette destination au fournisseur.
     *
     * Elle ne doit donc pas être exposée telle quelle dans
     * une réponse publique.
     */
    return {
      claimed: true,
      delivery,
    };
  }

  /**
   * Exécute une livraison déjà réclamée par le moteur de diffusion.
   *
   * IMPORTANT :
   * - seul SENDING peut provoquer un appel fournisseur;
   * - QUEUED doit d'abord passer par claimAlertDelivery();
   * - un succès fournisseur devient SENT;
   * - une erreur fournisseur devient FAILED.
   */
  async dispatchAlertDelivery(
    buildingId: string,
    alertId: string,
    deliveryId: string,
  ) {
    const deliveryBuilding = await this.prisma.building.findUnique({
      where: { id: buildingId },
      select: { organizationId: true },
    });
    if (!deliveryBuilding) throw new NotFoundException('Bâtiment introuvable');
    const { alert, program } = await this.getPopulationAlertForBuilding(
      buildingId,
      alertId,
    );

    if (alert.status !== PopulationAlertStatus.SENDING) {
      throw new BadRequestException(
        'Les livraisons ne peuvent être diffusées que pour une alerte SENDING',
      );
    }

    if (!alert.approvedAt || !alert.approvedByType || !alert.approvedById) {
      throw new BadRequestException(
        'L’alerte doit être approuvée avant toute diffusion',
      );
    }

    const delivery = await this.prisma.populationAlertDelivery.findFirst({
      where: {
        id: deliveryId,
        alertId: alert.id,
      },
      select: {
        id: true,
        idempotencyKey: true,
        channel: true,
        status: true,
        language: true,
        messageSnapshot: true,
        destinationSnapshot: true,
        suppressionReason: true,
        providerIdempotencyKey: true,
        attemptCount: true,
        claimedAt: true,
        leaseExpiresAt: true,
        outcomeUnknownAt: true,
        subscriber: {
          select: {
            status: true,
            isSynthetic: true,
            smsEnabled: true,
            emailEnabled: true,
            phone: true,
            phoneCanonical: true,
            email: true,
          },
        },
      },
    });

    if (!delivery) {
      throw new NotFoundException('Livraison Population introuvable');
    }

    /*
     * C'est la barrière anti-double-envoi.
     *
     * dispatchAlertDelivery() n'effectue jamais elle-même
     * QUEUED -> SENDING.
     */
    if (delivery.status !== PopulationDeliveryStatus.SENDING) {
      throw new BadRequestException(
        'La livraison doit être réclamée avant sa diffusion',
      );
    }

    if (
      alert.deliveryModeSnapshot !== PopulationDeliveryMode.LIVE ||
      delivery.suppressionReason !== null
    ) {
      throw new BadRequestException(
        'Livraison non admissible au transport externe',
      );
    }

    let currentSuppressionReason: PopulationDeliverySuppressionReason | null =
      null;
    if (
      !delivery.subscriber ||
      delivery.subscriber.status !== PopulationSubscriberStatus.ACTIVE
    ) {
      currentSuppressionReason =
        PopulationDeliverySuppressionReason.SUBSCRIBER_INACTIVE;
    } else if (delivery.subscriber.isSynthetic) {
      currentSuppressionReason =
        PopulationDeliverySuppressionReason.SYNTHETIC_RECIPIENT;
    } else if (
      (delivery.channel === PopulationAlertChannel.EMAIL &&
        !delivery.subscriber.emailEnabled) ||
      (delivery.channel === PopulationAlertChannel.SMS &&
        !delivery.subscriber.smsEnabled)
    ) {
      currentSuppressionReason =
        PopulationDeliverySuppressionReason.CHANNEL_DISABLED;
    } else if (
      delivery.channel === PopulationAlertChannel.SMS &&
      delivery.subscriber.phoneCanonical &&
      (await this.isSmsGloballySuppressed(delivery.subscriber.phoneCanonical))
    ) {
      currentSuppressionReason =
        PopulationDeliverySuppressionReason.GLOBAL_SMS_SUPPRESSION;
    } else {
      const currentDestination =
        delivery.channel === PopulationAlertChannel.EMAIL
          ? delivery.subscriber.email
          : this.smsDestination(delivery.subscriber);
      const destinationChanged =
        delivery.channel === PopulationAlertChannel.EMAIL
          ? currentDestination?.trim().toLowerCase() !==
            delivery.destinationSnapshot?.trim().toLowerCase()
          : currentDestination !== delivery.destinationSnapshot;
      if (!currentDestination || destinationChanged) {
        currentSuppressionReason =
          PopulationDeliverySuppressionReason.DESTINATION_CHANGED;
      }
    }

    if (currentSuppressionReason) {
      await this.prisma.populationAlertDelivery.updateMany({
        where: {
          id: delivery.id,
          alertId: alert.id,
          status: PopulationDeliveryStatus.SENDING,
        },
        data: {
          status: PopulationDeliveryStatus.SUPPRESSED,
          suppressionReason: currentSuppressionReason,
          claimedAt: null,
          leaseExpiresAt: null,
          nextAttemptAt: null,
          errorCode: currentSuppressionReason,
          errorMessage: 'Livraison supprimée après revalidation',
        },
      });
      return {
        deliveryId: delivery.id,
        status: PopulationDeliveryStatus.SUPPRESSED,
        suppressionReason: currentSuppressionReason,
      };
    }

    if (!delivery.destinationSnapshot) {
      const failedAt = new Date();

      await this.prisma.populationAlertDelivery.updateMany({
        where: {
          id: delivery.id,
          alertId: alert.id,
          status: PopulationDeliveryStatus.SENDING,
        },
        data: {
          status: PopulationDeliveryStatus.FAILED,
          failedAt,
          errorCode: 'DESTINATION_MISSING',
          errorMessage: 'Destination de communication absente',
          claimedAt: null,
          leaseExpiresAt: null,
        },
      });

      return {
        deliveryId: delivery.id,
        status: PopulationDeliveryStatus.FAILED,
        provider: null,
        providerMessageId: null,
        sentAt: null,
        failedAt,
        errorCode: 'DESTINATION_MISSING',
      };
    }

    if (delivery.attemptCount >= POPULATION_DELIVERY_MAX_TOTAL_ATTEMPTS) {
      await this.prisma.populationAlertDelivery.updateMany({
        where: {
          id: delivery.id,
          alertId: alert.id,
          status: PopulationDeliveryStatus.SENDING,
        },
        data: {
          status: PopulationDeliveryStatus.FAILED,
          failedAt: new Date(),
          claimedAt: null,
          leaseExpiresAt: null,
          errorCode: 'MAX_ATTEMPTS_REACHED',
          errorMessage: 'Nombre maximal de tentatives atteint',
        },
      });
      return {
        deliveryId: delivery.id,
        status: PopulationDeliveryStatus.FAILED,
      };
    }

    let providerIdempotencyKey = delivery.providerIdempotencyKey;
    if (
      delivery.channel === PopulationAlertChannel.EMAIL &&
      !providerIdempotencyKey
    ) {
      providerIdempotencyKey = randomUUID();
      const assigned = await this.prisma.populationAlertDelivery.updateMany({
        where: {
          id: delivery.id,
          alertId: alert.id,
          status: PopulationDeliveryStatus.SENDING,
          providerIdempotencyKey: null,
        },
        data: { providerIdempotencyKey },
      });
      if (assigned.count !== 1) {
        throw new Error(
          'Impossible d’attribuer la clé d’idempotence fournisseur',
        );
      }
    }

    const controlledTest = await this.controlledLiveTestGuard({
      buildingId,
      program,
      alert,
    });
    if (controlledTest.enabled) {
      this.controlledLiveTest!.assertDestination(
        delivery.channel,
        delivery.destinationSnapshot,
      );
    }

    if (controlledTest.prepared && delivery.attemptCount !== 0) {
      throw new BadRequestException('CONTROLLED_TEST_ATTEMPT_ALREADY_CONSUMED');
    }

    const attemptNumber = delivery.attemptCount + 1;
    const lastAttemptAt = new Date();
    const attemptStarted = await this.prisma.populationAlertDelivery.updateMany(
      {
        where: {
          id: delivery.id,
          alertId: alert.id,
          status: PopulationDeliveryStatus.SENDING,
          attemptCount: delivery.attemptCount,
          outcomeUnknownAt: null,
        },
        data: {
          attemptCount: { increment: 1 },
          lastAttemptAt,
          providerCallStartedAt: lastAttemptAt,
          nextAttemptAt: null,
          errorCode: null,
          errorMessage: null,
        },
      },
    );
    if (attemptStarted.count !== 1) {
      throw new Error('La tentative de livraison a déjà été prise en charge');
    }

    try {
      let providerResult;

      if (delivery.channel === PopulationAlertChannel.SMS) {
        providerResult = controlledTest.enabled
          ? await this.populationDeliveryService.sendSms(
              delivery.destinationSnapshot,
              delivery.messageSnapshot,
              deliveryBuilding.organizationId,
              'POPULATION_CONTROLLED_LIVE_TEST',
              delivery.idempotencyKey,
              {
                programId: program.id,
                alertId: alert.id,
                deliveryId: delivery.id,
              },
            )
          : await this.populationDeliveryService.sendSms(
              delivery.destinationSnapshot,
              delivery.messageSnapshot,
              deliveryBuilding.organizationId,
              'POPULATION_ALERT',
              delivery.idempotencyKey,
              undefined,
              undefined,
              { buildingId },
            );
      } else if (delivery.channel === PopulationAlertChannel.EMAIL) {
        const subject =
          delivery.language === PopulationPreferredLanguage.EN &&
          alert.titleEN?.trim()
            ? alert.titleEN.trim()
            : alert.titleFR.trim();

        /*
         * messageSnapshot contient le contenu approuvé
         * figé au moment du freeze.
         *
         * Le HTML est volontairement minimal pour le moment :
         * aucun contenu métier supplémentaire n'est inventé
         * au moment de l'envoi.
         */
        const escapeHtml = (value: string) =>
          value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;')
            .replace(/\r?\n/g, '<br>');
        const escapedMessage = escapeHtml(delivery.messageSnapshot);
        // La consigne (ce qu'il faut faire) manquait au courriel : elle est
        // ajoutée en gras sous le message, dans la langue du destinataire.
        const instruction =
          delivery.language === PopulationPreferredLanguage.EN
            ? alert.instructionEN?.trim() || alert.instructionFR?.trim()
            : alert.instructionFR?.trim();

        providerResult = await this.populationDeliveryService.sendEmail({
          destination: delivery.destinationSnapshot,
          subject,
          html:
            `<p>${escapedMessage}</p>` +
            (instruction
              ? `<p><strong>${escapeHtml(instruction)}</strong></p>`
              : ''),
          providerIdempotencyKey: providerIdempotencyKey!,
          organizationId: deliveryBuilding.organizationId,
          operation: controlledTest.enabled
            ? 'POPULATION_CONTROLLED_LIVE_TEST'
            : 'POPULATION_ALERT',
          controlledPopulationContext: controlledTest.enabled
            ? {
                programId: program.id,
                alertId: alert.id,
                deliveryId: delivery.id,
              }
            : undefined,
        });
      } else {
        throw new PopulationProviderError(
          'UNSUPPORTED_CHANNEL',
          'Canal de communication non pris en charge',
        );
      }

      const sentAt = new Date();

      /*
       * Compare-and-set également au retour fournisseur.
       * On ne doit pas écraser un état qui aurait changé.
       */
      const updated = await this.prisma.populationAlertDelivery.updateMany({
        where: {
          id: delivery.id,
          alertId: alert.id,
          status: PopulationDeliveryStatus.SENDING,
        },
        data: {
          status: PopulationDeliveryStatus.SENT,
          provider: providerResult.provider,
          providerMessageId: providerResult.providerMessageId,
          sentAt,
          failedAt: null,
          errorCode: null,
          errorMessage: null,
          claimedAt: null,
          leaseExpiresAt: null,
          nextAttemptAt: null,
          outcomeUnknownAt: null,
        },
      });

      if (updated.count !== 1) {
        const reconciled = await this.prisma.populationAlertDelivery.findUnique(
          {
            where: { id: delivery.id },
            select: {
              status: true,
              provider: true,
              providerMessageId: true,
              sentAt: true,
              deliveredAt: true,
              failedAt: true,
              errorCode: true,
            },
          },
        );
        if (
          reconciled &&
          reconciled.provider === providerResult.provider &&
          reconciled.providerMessageId === providerResult.providerMessageId &&
          (reconciled.status === PopulationDeliveryStatus.SENT ||
            reconciled.status === PopulationDeliveryStatus.DELIVERED)
        ) {
          return {
            deliveryId: delivery.id,
            status: reconciled.status,
            provider: reconciled.provider,
            providerMessageId: reconciled.providerMessageId,
            sentAt: reconciled.sentAt ?? sentAt,
            deliveredAt: reconciled.deliveredAt,
            failedAt: reconciled.failedAt,
            errorCode: reconciled.errorCode,
          };
        }
        throw new Error('État de livraison modifié pendant la diffusion');
      }

      return {
        deliveryId: delivery.id,
        status: PopulationDeliveryStatus.SENT,
        provider: providerResult.provider,
        providerMessageId: providerResult.providerMessageId,
        sentAt,
        failedAt: null,
        errorCode: null,
      };
    } catch (error) {
      /*
       * Une erreur fournisseur connue peut être conservée
       * sous forme contrôlée.
       *
       * Une erreur interne ne doit jamais injecter un objet,
       * une stack ou une destination dans errorMessage.
       */
      const providerError =
        error instanceof PopulationProviderError
          ? error
          : new PopulationProviderError(
              'DELIVERY_INTERNAL_ERROR',
              'Erreur interne lors de la diffusion',
            );

      const failureAt = new Date();
      const rateLimited = providerError.code === 'BREVO_HTTP_429';
      const retryable =
        providerError.outcome === 'RETRYABLE_CONFIRMED' &&
        attemptNumber <
          (rateLimited
            ? POPULATION_DELIVERY_RATE_LIMIT_MAX_ATTEMPTS
            : POPULATION_DELIVERY_MAX_ATTEMPTS) &&
        !controlledTest.prepared;
      const outcomeUnknown = providerError.outcome === 'OUTCOME_UNKNOWN';
      const safeErrorMessage = outcomeUnknown
        ? 'Résultat fournisseur à réconcilier'
        : retryable
          ? 'Échec fournisseur temporaire confirmé'
          : 'Échec fournisseur permanent confirmé';
      const backoffSchedule = rateLimited
        ? POPULATION_DELIVERY_RATE_LIMIT_BACKOFF_MS
        : POPULATION_DELIVERY_BACKOFF_MS;
      const nextAttemptAt = retryable
        ? new Date(
            failureAt.getTime() +
              backoffSchedule[
                Math.min(attemptNumber - 1, backoffSchedule.length - 1)
              ] +
              // Étalement : les messages refusés ensemble ne repartent pas
              // tous à la même milliseconde.
              (rateLimited ? Math.floor(Math.random() * 1_000) : 0),
          )
        : null;

      const failed = await this.prisma.populationAlertDelivery.updateMany({
        where: {
          id: delivery.id,
          alertId: alert.id,
          status: PopulationDeliveryStatus.SENDING,
        },
        data: outcomeUnknown
          ? {
              outcomeUnknownAt: failureAt,
              leaseExpiresAt: null,
              errorCode: providerError.code,
              errorMessage: safeErrorMessage,
            }
          : retryable
            ? {
                status: PopulationDeliveryStatus.QUEUED,
                nextAttemptAt,
                claimedAt: null,
                leaseExpiresAt: null,
                failedAt: null,
                errorCode: providerError.code,
                errorMessage: safeErrorMessage,
              }
            : {
                status: PopulationDeliveryStatus.FAILED,
                failedAt: failureAt,
                claimedAt: null,
                leaseExpiresAt: null,
                nextAttemptAt: null,
                errorCode: providerError.code,
                errorMessage: safeErrorMessage,
              },
      });

      /*
       * Si le succès fournisseur a déjà été enregistré SENT
       * mais qu'une erreur interne est survenue ensuite,
       * le compare-and-set empêche SENT -> FAILED.
       */
      if (failed.count !== 1) {
        throw error;
      }

      return {
        deliveryId: delivery.id,
        status: outcomeUnknown
          ? PopulationDeliveryStatus.SENDING
          : retryable
            ? PopulationDeliveryStatus.QUEUED
            : PopulationDeliveryStatus.FAILED,
        provider: null,
        providerMessageId: null,
        sentAt: null,
        failedAt: outcomeUnknown || retryable ? null : failureAt,
        nextAttemptAt,
        outcomeUnknown,
        errorCode: providerError.code,
      };
    }
  }

  /**
   * Résout temporairement une adresse citoyenne sans persister l'adresse
   * ni les coordonnées. La confirmation sera traitée dans le lot suivant.
   */
  async resolveSubscriberLocation(
    publicSlug: string,
    subscriberId: string,
    dto: ResolvePopulationLocationDto,
  ) {
    this.readiness.assertAccessReady();
    this.readiness.assertLocationTokenReady();
    this.readiness.assertGeocodingReady();
    const program = await this.prisma.populationProgram.findUnique({
      where: { publicSlug },
      select: {
        id: true,
        rueFacilityProfile: {
          select: { buildingId: true },
        },
      },
    });

    if (!program) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    this.verifySubscriberAccessToken(dto.accessToken, subscriberId, program.id);

    const operationalProfile = await this.assertPopulationOperational(
      program.rueFacilityProfile.buildingId,
    );
    if (operationalProfile.populationProgram?.id !== program.id) {
      throw new BadRequestException(
        'Le programme Sentinelle Population n’est pas actif',
      );
    }

    const subscriber = await this.prisma.populationSubscriber.findFirst({
      where: {
        id: subscriberId,
        programId: program.id,
        status: PopulationSubscriberStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!subscriber) {
      throw new BadRequestException('Accès citoyen invalide');
    }

    const locationTokenKey = this.getPopulationLocationTokenKey();
    let results: Awaited<ReturnType<GeocodingService['geocodeCandidates']>>;
    try {
      results = await this.geocodingService.geocodeCandidates({
        addressLine: dto.addressLine,
        city: dto.city,
        province: dto.province,
        postalCode: dto.postalCode,
        country: 'CA',
      });
    } catch (error) {
      this.translateGeocodingError(error);
    }

    if (results.length > 1) {
      const issuedAt = Date.now();
      return {
        status: 'SELECTION_REQUIRED' as const,
        candidates: results.slice(0, 5).map((result) => ({
          label: result.normalizedAddress.addressLine!,
          locality: [
            result.normalizedAddress.city,
            result.normalizedAddress.province,
            result.normalizedAddress.postalCode,
          ]
            .filter(Boolean)
            .join(', ')
            .replace(/, ([A-Z]\d[A-Z] \d[A-Z]\d)$/, ' $1'),
          selectionToken: this.createLocationSelectionToken(
            subscriber.id,
            program.id,
            result,
            locationTokenKey,
            issuedAt,
          ),
        })),
        expiresAt: new Date(
          issuedAt + POPULATION_LOCATION_RESOLUTION_TTL_MS,
        ).toISOString(),
      };
    }

    const result = results[0];

    const resolution = this.createLocationResolutionToken(
      subscriber.id,
      program.id,
      result,
      locationTokenKey,
    );

    return {
      status: 'RESOLVED' as const,
      location: result.normalizedAddress,
      resolutionToken: resolution.token,
      expiresAt: new Date(resolution.expiresAt).toISOString(),
    };
  }

  async selectSubscriberLocation(
    publicSlug: string,
    subscriberId: string,
    dto: SelectPopulationLocationDto,
  ) {
    this.readiness.assertAccessReady();
    this.readiness.assertLocationTokenReady();
    const program = await this.prisma.populationProgram.findUnique({
      where: { publicSlug },
      select: {
        id: true,
        rueFacilityProfile: { select: { buildingId: true } },
      },
    });
    if (!program) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    this.verifySubscriberAccessToken(dto.accessToken, subscriberId, program.id);
    const operationalProfile = await this.assertPopulationOperational(
      program.rueFacilityProfile.buildingId,
    );
    if (operationalProfile.populationProgram?.id !== program.id) {
      throw new BadRequestException(
        'Le programme Sentinelle Population n’est pas actif',
      );
    }
    const subscriber = await this.prisma.populationSubscriber.findFirst({
      where: {
        id: subscriberId,
        programId: program.id,
        status: PopulationSubscriberStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!subscriber) throw new BadRequestException('Accès citoyen invalide');

    const selected = this.verifyLocationSelectionToken(
      dto.selectionToken,
      subscriber.id,
      program.id,
    );
    const result: GeocodingResult = {
      latitude: selected.latitude,
      longitude: selected.longitude,
      normalizedAddress: selected.normalizedAddress,
      provider: 'TOKEN',
    };
    const resolution = this.createLocationResolutionToken(
      subscriber.id,
      program.id,
      result,
      this.getPopulationLocationTokenKey(),
    );
    return {
      status: 'RESOLVED' as const,
      location: selected.normalizedAddress,
      resolutionToken: resolution.token,
      expiresAt: new Date(resolution.expiresAt).toISOString(),
    };
  }

  async confirmSubscriberLocation(
    publicSlug: string,
    subscriberId: string,
    dto: ConfirmPopulationLocationDto,
  ) {
    this.readiness.assertAccessReady();
    this.readiness.assertLocationTokenReady();
    const program = await this.prisma.populationProgram.findUnique({
      where: { publicSlug },
      select: {
        id: true,
        rueFacilityProfile: { select: { buildingId: true } },
      },
    });
    if (!program) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    this.verifySubscriberAccessToken(dto.accessToken, subscriberId, program.id);
    const operationalProfile = await this.assertPopulationOperational(
      program.rueFacilityProfile.buildingId,
    );
    if (operationalProfile.populationProgram?.id !== program.id) {
      throw new BadRequestException(
        'Le programme Sentinelle Population n’est pas actif',
      );
    }

    const subscriber = await this.prisma.populationSubscriber.findFirst({
      where: {
        id: subscriberId,
        programId: program.id,
        status: PopulationSubscriberStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!subscriber) throw new BadRequestException('Accès citoyen invalide');

    const resolution = this.verifyLocationResolutionToken(
      dto.resolutionToken,
      subscriberId,
      program.id,
    );
    const resolvedAt = new Date(resolution.iat);
    const updated = await this.prisma.populationSubscriber.updateMany({
      where: {
        id: subscriberId,
        programId: program.id,
        status: PopulationSubscriberStatus.ACTIVE,
        OR: [
          { locationResolvedAt: null },
          { locationResolvedAt: { lt: resolvedAt } },
        ],
      },
      data: {
        latitude: resolution.latitude,
        longitude: resolution.longitude,
        locationSource: 'GEOCODED_ADDRESS',
        locationResolvedAt: resolvedAt,
      },
    });

    if (updated.count === 0) {
      const current = await this.prisma.populationSubscriber.findFirst({
        where: {
          id: subscriberId,
          programId: program.id,
          status: PopulationSubscriberStatus.ACTIVE,
        },
        select: { latitude: true, longitude: true, locationResolvedAt: true },
      });
      const idempotent =
        current?.locationResolvedAt?.getTime() === resolution.iat &&
        current.latitude === resolution.latitude &&
        current.longitude === resolution.longitude;
      if (!idempotent) {
        throw new ConflictException(
          'Cette confirmation de localisation est obsolète',
        );
      }
    }

    return {
      confirmed: true,
      locationConfigured: true,
      resolvedAt: resolvedAt.toISOString(),
    };
  }

  /**
   * Retourne le profil minimal d'un citoyen authentifié.
   *
   * Les coordonnées sont masquées : le portail n'a pas besoin
   * de retourner inutilement le téléphone ou le courriel complet.
   */
  async getSubscriberProfile(
    publicSlug: string,
    subscriberId: string,
    dto: PopulationAccessDto,
  ) {
    const program = await this.prisma.populationProgram.findUnique({
      where: {
        publicSlug,
      },
      select: {
        id: true,
        smsEnabled: true,
        emailEnabled: true,
      },
    });

    if (!program) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    this.verifySubscriberAccessToken(dto.accessToken, subscriberId, program.id);

    const subscriber = await this.prisma.populationSubscriber.findFirst({
      where: {
        id: subscriberId,
        programId: program.id,
      },
      select: {
        id: true,
        status: true,
        preferredLanguage: true,
        phone: true,
        phoneCanonical: true,
        email: true,
        emailCanonical: true,
        smsEnabled: true,
        emailEnabled: true,
        verifiedAt: true,
        unsubscribedAt: true,
        latitude: true,
        longitude: true,
        locationResolvedAt: true,
      },
    });

    if (!subscriber) {
      throw new NotFoundException('Inscription introuvable');
    }

    const maskEmail = (email: string | null) => {
      if (!email) return null;

      const [localPart, domain] = email.split('@');

      if (!domain) return '***';

      const visibleLocal = localPart.length <= 1 ? '*' : `${localPart[0]}***`;

      return `${visibleLocal}@${domain}`;
    };

    const phoneCanonical =
      subscriber.phoneCanonical ??
      this.tryNormalizeLegacyPopulationPhone(subscriber.phone);
    const emailCanonical =
      subscriber.emailCanonical ??
      subscriber.email?.trim().toLowerCase() ??
      null;
    const fingerprints = this.contactCrypto
      ? [
          phoneCanonical
            ? this.contactCrypto.fingerprintDestination({
                type: PopulationContactChangeType.PHONE,
                canonicalDestination: phoneCanonical,
              })
            : null,
          emailCanonical
            ? this.contactCrypto.fingerprintDestination({
                type: PopulationContactChangeType.EMAIL,
                canonicalDestination: emailCanonical,
              })
            : null,
        ].filter((value): value is string => Boolean(value))
      : [];
    const applied = fingerprints.length
      ? await this.prisma.populationContactChangeChallenge.findMany({
          where: {
            subscriberId,
            status: PopulationContactChangeStatus.APPLIED,
          },
          select: { type: true, proposedDestinationFingerprint: true },
          orderBy: { appliedAt: 'desc' },
          take: 4,
        })
      : [];
    const phoneEvidence = applied.filter(
      (row) => row.type === PopulationContactChangeType.PHONE,
    );
    const phoneVerified = Boolean(
      phoneCanonical &&
      (phoneEvidence.some(
        (row) => row.proposedDestinationFingerprint === fingerprints[0],
      ) ||
        (phoneEvidence.length === 0 &&
          subscriber.smsEnabled &&
          subscriber.verifiedAt)),
    );
    const emailFingerprint =
      emailCanonical && this.contactCrypto
        ? this.contactCrypto.fingerprintDestination({
            type: PopulationContactChangeType.EMAIL,
            canonicalDestination: emailCanonical,
          })
        : null;
    const emailEvidence = applied.filter(
      (row) => row.type === PopulationContactChangeType.EMAIL,
    );
    const emailVerified = Boolean(
      emailCanonical &&
      (emailEvidence.some(
        (row) => row.proposedDestinationFingerprint === emailFingerprint,
      ) ||
        (emailEvidence.length === 0 &&
          subscriber.emailEnabled &&
          subscriber.verifiedAt)),
    );
    const phoneSuppressed = phoneCanonical
      ? await this.isSmsGloballySuppressed(phoneCanonical)
      : false;

    return {
      id: subscriber.id,
      status: subscriber.status,
      preferredLanguage: subscriber.preferredLanguage,

      channels: {
        sms: {
          available: Boolean(this.smsDestination(subscriber)),
          enabled: subscriber.smsEnabled,
          destination: this.maskPopulationPhone(subscriber),
        },

        email: {
          available: Boolean(subscriber.email),
          enabled: subscriber.emailEnabled,
          destination: maskEmail(subscriber.email),
        },
      },

      verifiedAt: subscriber.verifiedAt,
      communications: {
        phone: {
          exists: Boolean(phoneCanonical),
          maskedDestination: this.maskPopulationPhone(subscriber),
          verified: phoneVerified,
          localEnabled: subscriber.smsEnabled,
          programEnabled: program.smsEnabled,
          suppressed: phoneSuppressed,
          effectivelyAvailable: Boolean(
            phoneCanonical &&
            phoneVerified &&
            subscriber.smsEnabled &&
            program.smsEnabled &&
            !phoneSuppressed,
          ),
          actionRequired: Boolean(
            phoneCanonical && (!phoneVerified || phoneSuppressed),
          ),
        },
        email: {
          exists: Boolean(emailCanonical),
          maskedDestination: maskEmail(emailCanonical),
          verified: emailVerified,
          localEnabled: subscriber.emailEnabled,
          programEnabled: program.emailEnabled,
          effectivelyAvailable: Boolean(
            emailCanonical &&
            emailVerified &&
            subscriber.emailEnabled &&
            program.emailEnabled,
          ),
          actionRequired: Boolean(emailCanonical && !emailVerified),
        },
      },
      unsubscribedAt: subscriber.unsubscribedAt,
      locationConfigured:
        subscriber.latitude != null && subscriber.longitude != null,
      locationResolvedAt: subscriber.locationResolvedAt,
    };
  }

  /**
   * Modifie les préférences non sensibles d'un citoyen authentifié.
   */
  async updateSubscriberPreferences(
    publicSlug: string,
    subscriberId: string,
    dto: UpdatePopulationPreferencesDto,
  ) {
    const program = await this.prisma.populationProgram.findUnique({
      where: {
        publicSlug,
      },
      select: {
        id: true,
        consentVersion: true,
      },
    });

    if (!program) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    this.verifySubscriberAccessToken(dto.accessToken, subscriberId, program.id);

    const subscriber = await this.prisma.populationSubscriber.findFirst({
      where: {
        id: subscriberId,
        programId: program.id,
      },
    });

    if (!subscriber) {
      throw new NotFoundException('Inscription introuvable');
    }

    if (subscriber.status !== PopulationSubscriberStatus.ACTIVE) {
      throw new BadRequestException(
        'Cette inscription ne peut pas être modifiée',
      );
    }

    if (!program.consentVersion) {
      throw new BadRequestException(
        'La version du consentement du programme est invalide',
      );
    }

    if (subscriber.preferredLanguage === dto.preferredLanguage) {
      return {
        updated: false,
        preferredLanguage: subscriber.preferredLanguage,
      };
    }

    const occurredAt = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.populationSubscriber.update({
        where: {
          id: subscriber.id,
        },
        data: {
          preferredLanguage: dto.preferredLanguage,
        },
      });

      await tx.populationConsentEvent.create({
        data: {
          programId: program.id,
          subscriberId: subscriber.id,
          type: PopulationConsentEventType.CONSENT_UPDATED,
          consentVersion: program.consentVersion!,
          smsEnabled: subscriber.smsEnabled,
          emailEnabled: subscriber.emailEnabled,
          source: 'PUBLIC_PORTAL',
          occurredAt,
        },
      });
    });

    return {
      updated: true,
      preferredLanguage: dto.preferredLanguage,
    };
  }

  /**
   * Désabonne un citoyen authentifié.
   *
   * Le subscriberId seul n'est jamais considéré comme une preuve
   * d'autorisation. Un jeton signé obtenu après vérification OTP
   * est obligatoire.
   */
  async unsubscribeSubscriber(
    publicSlug: string,
    subscriberId: string,
    dto: UnsubscribePopulationSubscriberDto,
  ) {
    const program = await this.prisma.populationProgram.findUnique({
      where: {
        publicSlug,
      },
      select: {
        id: true,
        consentVersion: true,
      },
    });

    if (!program) {
      throw new NotFoundException(
        'Programme Sentinelle Population introuvable',
      );
    }

    this.verifySubscriberAccessToken(dto.accessToken, subscriberId, program.id);

    const subscriber = await this.prisma.populationSubscriber.findFirst({
      where: {
        id: subscriberId,
        programId: program.id,
      },
    });

    if (!subscriber) {
      throw new NotFoundException('Inscription introuvable');
    }

    if (subscriber.status === PopulationSubscriberStatus.UNSUBSCRIBED) {
      return {
        unsubscribed: true,
        status: PopulationSubscriberStatus.UNSUBSCRIBED,
      };
    }

    if (subscriber.status !== PopulationSubscriberStatus.ACTIVE) {
      throw new BadRequestException(
        'Cette inscription ne peut pas être désabonnée',
      );
    }

    if (!program.consentVersion) {
      throw new BadRequestException(
        'La version du consentement du programme est invalide',
      );
    }

    const consentVersion = program.consentVersion;
    const unsubscribedAt = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.populationSubscriber.update({
        where: {
          id: subscriber.id,
        },
        data: {
          status: PopulationSubscriberStatus.UNSUBSCRIBED,
          smsEnabled: false,
          emailEnabled: false,
          unsubscribedAt,
        },
      });

      await tx.populationConsentEvent.create({
        data: {
          programId: program.id,
          subscriberId: subscriber.id,
          type: PopulationConsentEventType.UNSUBSCRIBED,
          consentVersion,

          smsEnabled: false,
          emailEnabled: false,

          source: 'PUBLIC_PORTAL',
          occurredAt: unsubscribedAt,
        },
      });
    });

    return {
      unsubscribed: true,
      status: PopulationSubscriberStatus.UNSUBSCRIBED,
    };
  }

  /**
   * Retourne la configuration opérationnelle de Sentinelle Population.
   *
   * Cette vue est volontairement limitée à la configuration du programme :
   * aucune donnée nominative d'abonné n'est retournée ici.
   *
   * Le site doit être confirmé comme assujetti au RUE, mais le programme
   * n'a pas besoin d'être ACTIVE pour être consulté/configuré.
   */
  async getProgramConfiguration(buildingId: string) {
    const profile = await this.assertPopulationEligible(buildingId);

    const program = profile.populationProgram;

    if (!program) {
      return {
        configured: false,
        rueFacilityProfileId: profile.id,
        status: PopulationProgramStatus.NOT_CONFIGURED,
        program: null,
      };
    }

    return {
      configured: true,
      rueFacilityProfileId: profile.id,
      status: program.status,
      program: {
        id: program.id,
        deliveryMode: program.deliveryMode,
        governanceMode: program.governanceMode,
        publicSlug: program.publicSlug,

        nameFR: program.nameFR,
        nameEN: program.nameEN,

        descriptionFR: program.descriptionFR,
        descriptionEN: program.descriptionEN,

        publicPhone: program.publicPhone,
        publicEmail: program.publicEmail,
        websiteUrl: program.websiteUrl,

        registrationEnabled: program.registrationEnabled,

        smsEnabled: program.smsEnabled,
        emailEnabled: program.emailEnabled,

        privacyTextFR: program.privacyTextFR,
        privacyTextEN: program.privacyTextEN,

        consentTextFR: program.consentTextFR,
        consentTextEN: program.consentTextEN,
        consentVersion: program.consentVersion,

        activatedAt: program.activatedAt,
        suspendedAt: program.suspendedAt,
        archivedAt: program.archivedAt,

        createdAt: program.createdAt,
        updatedAt: program.updatedAt,
      },
    };
  }
  /**
   * Crée ou met à jour la configuration Sentinelle Population.
   *
   * Cette opération :
   * - exige un site confirmé assujetti au RUE;
   * - ne peut jamais activer le programme;
   * - place un nouveau programme en CONFIGURING;
   * - conserve l'état existant lors des modifications ultérieures.
   *
   * Les transitions READY / ACTIVE / SUSPENDED / ARCHIVED sont gérées
   * par des opérations métier distinctes.
   */
  private getProgramConfigurationRequirements(program: {
    publicSlug: string;
    nameFR: string;
    smsEnabled: boolean;
    emailEnabled: boolean;
    privacyTextFR?: string | null;
    consentTextFR?: string | null;
    consentVersion?: string | null;
  }) {
    const missingRequirements: string[] = [];

    if (!program.publicSlug?.trim()) {
      missingRequirements.push('PUBLIC_SLUG_REQUIRED');
    }

    if (!program.nameFR?.trim()) {
      missingRequirements.push('NAME_FR_REQUIRED');
    }

    if (!program.smsEnabled && !program.emailEnabled) {
      missingRequirements.push('DELIVERY_CHANNEL_REQUIRED');
    }

    if (!program.privacyTextFR?.trim()) {
      missingRequirements.push('PRIVACY_TEXT_FR_REQUIRED');
    }

    if (!program.consentTextFR?.trim()) {
      missingRequirements.push('CONSENT_TEXT_FR_REQUIRED');
    }

    if (!program.consentVersion?.trim()) {
      missingRequirements.push('CONSENT_VERSION_REQUIRED');
    }

    return missingRequirements;
  }

  async configureProgram(
    buildingId: string,
    dto: ConfigurePopulationProgramDto,
  ) {
    const profile = await this.assertPopulationEligible(buildingId);

    const data = {
      publicSlug: dto.publicSlug,
      nameFR: dto.nameFR,
      nameEN: dto.nameEN ?? null,
      descriptionFR: dto.descriptionFR ?? null,
      descriptionEN: dto.descriptionEN ?? null,
      publicPhone: dto.publicPhone ?? null,
      publicEmail: dto.publicEmail ?? null,
      websiteUrl: dto.websiteUrl ?? null,
      registrationEnabled: dto.registrationEnabled,
      smsEnabled: dto.smsEnabled,
      emailEnabled: dto.emailEnabled,
      privacyTextFR: dto.privacyTextFR ?? null,
      privacyTextEN: dto.privacyTextEN ?? null,
      consentTextFR: dto.consentTextFR ?? null,
      consentTextEN: dto.consentTextEN ?? null,
      consentVersion: dto.consentVersion ?? null,
    };

    const existingProgram = profile.populationProgram;

    if (existingProgram?.status === PopulationProgramStatus.ARCHIVED) {
      throw new BadRequestException(
        'Un programme archivé ne peut plus être modifié',
      );
    }

    if (
      existingProgram?.status === PopulationProgramStatus.READY ||
      existingProgram?.status === PopulationProgramStatus.ACTIVE
    ) {
      const missingRequirements =
        this.getProgramConfigurationRequirements(data);

      if (missingRequirements.length > 0) {
        throw new BadRequestException({
          message:
            'Cette modification rendrait le programme Sentinelle Population invalide',
          missingRequirements,
        });
      }
    }

    const program = await this.prisma.populationProgram.upsert({
      where: {
        rueFacilityProfileId: profile.id,
      },
      create: {
        rueFacilityProfileId: profile.id,
        status: PopulationProgramStatus.CONFIGURING,
        ...data,
      },
      update: data,
    });

    return program;
  }
}
