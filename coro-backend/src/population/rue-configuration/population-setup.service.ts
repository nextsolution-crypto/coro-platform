import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { computeSetup, SetupSnapshot } from './population-setup';

// Lecture des données pour la liste de mise en service (population-setup.ts).
@Injectable()
export class PopulationSetupService {
  constructor(private readonly prisma: PrismaService) {}

  async get(buildingId: string, organizationId: string) {
    const building = await this.prisma.building.findFirst({
      where: { id: buildingId, organizationId },
      select: { latitude: true, longitude: true },
    });
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    const profile = await this.prisma.rueFacilityProfile.findUnique({
      where: { buildingId },
      select: {
        assessmentStatus: true,
        substances: { where: { isActive: true }, select: { validatedAt: true } },
        emergencyScenarios: {
          where: { isActive: true },
          select: {
            id: true, nameFR: true, validatedAt: true, defaultProtectiveAction: true, publicInstructionFR: true,
            dispersionReviewedAt: true, dispersionModelName: true, dispersionStudyTitle: true, dispersionStudyReference: true,
            dispersionStudyDate: true, toxicEndpointName: true, toxicEndpointConcentrationPpm: true,
            toxicEndpointAveragingTimeSeconds: true, windSpeedMetersPerSecond: true, atmosphericStabilityClass: true,
            releaseDurationSeconds: true, receptorHeightMeters: true, dispersionAssumptions: true, dispersionLimitations: true,
            alertTitleFR: true, alertMessageFR: true, allClearTitleFR: true, allClearMessageFR: true, messagesApprovedAt: true,
            dispersionSourceFile: {
              select: { visibility: true, status: true, lifecycleState: true, revokedAt: true, expiresAt: true, supersededEffectiveAt: true },
            },
            impactZones: {
              where: { isActive: true },
              select: {
                code: true, nameFR: true, purpose: true, maxDistanceKm: true, geometry: true, protectiveAction: true,
                instructionFR: true, validatedAt: true, approvedForAlerting: true,
              },
            },
          },
        },
        surroundingAssets: { where: { isActive: true, isSensitive: true }, select: { name: true, latitude: true } },
        localAuthorities: { where: { isActive: true }, select: { id: true } },
        populationProgram: {
          select: {
            id: true, status: true, deliveryMode: true, nameFR: true, smsEnabled: true, emailEnabled: true,
            privacyTextFR: true, consentTextFR: true, consentVersion: true, registrationEnabled: true,
          },
        },
      },
    });
    const p = profile as any;
    const program = p?.populationProgram ?? null;
    const [activeSubscribers, testAlertsSent] = program
      ? await Promise.all([
          this.prisma.populationSubscriber.count({ where: { programId: program.id, status: 'ACTIVE' } }),
          this.prisma.populationAlert.count({ where: { programId: program.id, type: 'TEST', status: { in: ['ACTIVE', 'ENDED'] } } }),
        ])
      : [0, 0];
    const snapshot: SetupSnapshot = {
      hasGps: building.latitude !== null && building.longitude !== null,
      profile: p
        ? {
            assessmentStatus: p.assessmentStatus,
            substances: p.substances,
            scenarios: p.emergencyScenarios,
            sensitiveAssets: p.surroundingAssets.map((a: any) => ({ name: a.name, hasGps: a.latitude !== null })),
            authorities: p.localAuthorities.length,
          }
        : null,
      program,
      activeSubscribers,
      testAlertsSent,
    };
    return computeSetup(snapshot);
  }
}
