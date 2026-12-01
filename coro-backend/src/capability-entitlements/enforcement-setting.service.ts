import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { FamilyEntitlementService } from './family-entitlement.service';
import {
  ENFORCED_FAMILIES,
  capabilityEnforcementMode,
  enforcementModeSource,
  setPersistedEnforcementMode,
} from './family-entitlement';

const SETTING_ID = 'platform';

/**
 * Bascule observation / strict du contrôle des options, pilotée depuis
 * l'application. La valeur est relue toutes les 30 secondes pour que
 * chaque processus du serveur applique le même mode.
 */
@Injectable()
export class EnforcementSettingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('CapabilityEnforcementSetting');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly families: FamilyEntitlementService,
  ) {}

  async onModuleInit() {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh(), 30_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async refresh() {
    try {
      const row = await this.prisma.platformControlCenterSetting.findUnique({
        where: { id: SETTING_ID },
        select: { capabilityEnforcement: true },
      });
      setPersistedEnforcementMode(row?.capabilityEnforcement ?? null);
    } catch (error) {
      this.logger.warn(`Lecture du mode de contrôle impossible : ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Clients qui perdraient une option dans leur portail si le contrôle devenait strict. */
  async preflight() {
    const clients = await this.prisma.client.findMany({
      where: { isActive: true, organization: { isActive: true } },
      select: {
        id: true,
        name: true,
        organizationId: true,
        organization: { select: { name: true, isInternal: true } },
        buildings: { where: { isActive: true }, select: { id: true } },
      },
      orderBy: [{ organization: { name: 'asc' } }, { name: 'asc' }],
    });
    const kioskBuildings = new Set(
      (
        await this.prisma.buildingKioskToken.findMany({
          where: { isActive: true, buildingId: { in: clients.flatMap((c) => c.buildings.map((b) => b.id)) } },
          select: { buildingId: true },
        })
      ).map((k) => k.buildingId),
    );
    const rows: Array<{ organizationId: string; organizationName: string; clientId: string; clientName: string; missing: string[]; usesSentinelle: boolean }> = [];
    for (const client of clients) {
      const families = await this.families.familiesFor({ organizationId: client.organizationId, clientId: client.id });
      const missing = ENFORCED_FAMILIES.filter((family) => !families[family]);
      if (!missing.length) continue;
      rows.push({
        organizationId: client.organizationId,
        organizationName: client.organization.name,
        clientId: client.id,
        clientName: client.name,
        missing,
        usesSentinelle: client.buildings.some((b) => kioskBuildings.has(b.id)) && missing.includes('SENTINELLE'),
      });
    }
    return rows;
  }

  async status() {
    return {
      mode: capabilityEnforcementMode(),
      source: enforcementModeSource(),
      families: ENFORCED_FAMILIES,
      preflight: await this.preflight(),
    };
  }

  async change(mode: string, reason: string, actorUserId: string) {
    if (mode !== 'AUDIT' && mode !== 'ENFORCE') throw new BadRequestException('Mode inconnu.');
    if (!reason || reason.trim().length < 3) throw new BadRequestException('Raison obligatoire.');
    if (enforcementModeSource() === 'ENVIRONMENT')
      throw new BadRequestException('Le mode est imposé par le serveur (variable CAPABILITY_ENFORCEMENT) : il ne peut pas être changé ici.');
    const before = capabilityEnforcementMode();
    await this.prisma.$transaction(async (tx) => {
      await tx.platformControlCenterSetting.upsert({
        where: { id: SETTING_ID },
        create: { id: SETTING_ID, capabilityEnforcement: mode, updatedByUserId: actorUserId },
        update: { capabilityEnforcement: mode, updatedByUserId: actorUserId },
      });
      await this.audit.record(tx, {
        actorUserId,
        action: 'CAPABILITY_ENFORCEMENT_CHANGED',
        targetType: 'PlatformControlCenterSetting',
        targetId: SETTING_ID,
        targetLabel: 'Contrôle des options',
        reason: reason.trim(),
        beforeData: { mode: before },
        afterData: { mode },
      });
    });
    setPersistedEnforcementMode(mode);
    return this.status();
  }
}
