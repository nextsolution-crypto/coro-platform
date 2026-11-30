import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OccupancyService } from '../occupancy/occupancy.service';
import { DemoCommunicationPolicyService } from '../demo-environment/demo-communication-policy.service';
import { DemoCommunicationChannel } from '@prisma/client';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';

@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);

  constructor(
    private prisma: PrismaService,
    private occupancyService: OccupancyService,
    @Optional() private readonly demoCommunicationPolicy?: DemoCommunicationPolicyService,
  ) {}

  private async allowExternalEmail(organizationId: string, operation: string, recipient: string, payload: unknown) {
    if (!this.demoCommunicationPolicy) {
      if (process.env.NODE_ENV === 'production') throw new Error('DEMO_COMMUNICATION_POLICY_REQUIRED');
      return true;
    }
    const decision = await this.demoCommunicationPolicy.evaluate({
      organizationId,
      channel: DemoCommunicationChannel.EMAIL,
      operation,
      recipient,
      payload,
    });
    return decision.disposition === 'LIVE';
  }

  @Cron(CronExpression.EVERY_DAY_AT_9AM)
  async checkPendingSignatures() {
    return PlatformMonitor.track('reminders.signatures', () =>
      this.checkPendingSignaturesRun(),
    );
  }

  async checkPendingSignaturesRun() {
    this.logger.log('Vérification des signatures en attente...');

    // Trouver tous les projets VALIDATED avec un PDF exporté mais non signé
    const projects = await this.prisma.project.findMany({
      where: {
        status: { in: ['VALIDATED', 'EXPORTED'] },
        exportedPdfFr: { not: null },
        // Pas encore signé — officialPdfFr est null
        officialPdfFr: null,
      },
      include: {
        client: true,
        building: true,
        organization: {
          include: {
            users: {
              where: { role: { in: [UserRole.ADMIN, UserRole.OPERATOR] } },
              take: 1,
            },
          },
        },
        documents: {
          select: { updatedAt: true },
          take: 1,
        },
      },
    });

    const now = new Date();

    for (const project of projects) {
      // Calculer les jours depuis l'export
      const exportDate = project.updatedAt;
      const daysSinceExport = Math.floor((now.getTime() - exportDate.getTime()) / (1000 * 60 * 60 * 24));

      // Envoyer rappel à J+7, J+14, J+21
      if (![7, 14, 21].includes(daysSinceExport)) continue;

      const p = project as any;
      const conseiller = p.organization?.users?.[0];
      if (!conseiller) continue;

      const isUrgent = daysSinceExport >= 14;

      try {
        // Notifier le conseiller
        await this.sendReminderEmail({
          organizationId: p.organizationId,
          to: conseiller.email,
          toName: `${conseiller.firstName} ${conseiller.lastName}`,
          projectName: p.name,
          clientName: p.client?.name || '—',
          buildingName: p.building?.name || '—',
          daysSince: daysSinceExport,
          isUrgent,
          isConseiller: true,
        });

        this.logger.log(`Rappel J+${daysSinceExport} envoyé pour le projet ${p.name}`);

        // À J+21, notifier aussi l'admin
        if (daysSinceExport === 21) {
          const admin = p.organization?.users?.find((u: any) => u.role === UserRole.ADMIN);
          if (admin && admin.email !== conseiller.email) {
            await this.sendReminderEmail({
              organizationId: p.organizationId,
              to: admin.email,
              toName: `${admin.firstName} ${admin.lastName}`,
              projectName: p.name,
              clientName: p.client?.name || '—',
              buildingName: p.building?.name || '—',
              daysSince: daysSinceExport,
              isUrgent: true,
              isConseiller: false,
            });
          }
        }
      } catch (e) {
        this.logger.error(`Erreur rappel projet ${project.name}:`, e);
      }
    }
  }

  // ── Snapshot résilience — tous les jours à 23h50 ──────────────────────────
  @Cron('50 23 * * *')
  async saveAllResilienceSnapshots() {
    return PlatformMonitor.track('resilience.snapshot', () =>
      this.saveAllResilienceSnapshotsRun(),
    );
  }

  async saveAllResilienceSnapshotsRun() {
    this.logger.log('Sauvegarde des snapshots de résilience...');
    try {
      const buildings = await this.prisma.building.findMany({
        where: { isActive: true },
        include: { kioskToken: { select: { token: true } } },
      });
      let saved = 0;
      for (const building of buildings) {
        if (!building.kioskToken?.token) continue;
        await this.occupancyService.saveResilienceSnapshot(building.id, building.kioskToken.token);
        saved++;
      }
      this.logger.log(`[ResilienceSnapshot] ${saved} snapshots sauvegardés`);
    } catch (err) { this.logger.error('[ResilienceSnapshot] Erreur CRON:', err); }
  }

  // ── Fermeture automatique des check-ins oubliés — toutes les heures ───────
  @Cron('0 * * * *') // Toutes les heures
  async closeStaleCheckins() {
    return PlatformMonitor.track('occupancy.close-stale-checkins', () =>
      this.closeStaleCheckinsRun(),
    );
  }

  async closeStaleCheckinsRun() {
    this.logger.log('Fermeture des check-ins oubliés...');
    // Présences de plus de 16 h; préserver les sites en intervention.
    const cutoff = new Date(Date.now() - 16 * 60 * 60 * 1000); // 16h
    const result = await this.prisma.occupancyRecord.updateMany({
      where: {
        status: 'IN',
        checkedInAt: { lt: cutoff },
        building: {
          incidentEvents: {
            none: { status: { in: ['PRE_ALERT', 'ACTIVE', 'CONTAINED'] } },
          },
          evacuationEvents: { none: { status: 'ACTIVE' } },
        },
      },
      data: {
        status: 'OUT',
        checkedOutAt: new Date(),
        checkoutSource: 'AUTO_STALE_16H',
      },
    });
    this.logger.log(`${result.count} check-ins fermés automatiquement`);
  }

  // ── Purge automatique registre Sentinelle ─────────────────────────────────
  // Rétention : présences et invitations 12 mois, évacuations 36 mois
  // (preuve ISO 22301 / CNPI). Une présence citée par une évacuation encore
  // conservée est gardée jusqu'à la fin de la rétention de cette évacuation :
  // sans cette règle, la contrainte EvacuationCheckIn → OccupancyRecord fait
  // échouer toute la purge dès qu'une évacuation a plus de 12 mois (M5-03).
  // Chaque étape est indépendante : l'échec de l'une est journalisé comme
  // alerte et n'empêche pas les autres.
  @Cron('0 2 * * *') // Chaque nuit à 2h
  async purgeOldOccupancyRecords(now: Date = new Date()) {
    return PlatformMonitor.track('occupancy.purge', () =>
      this.purgeOldOccupancyRecordsRun(now),
    );
  }

  async purgeOldOccupancyRecordsRun(now: Date = new Date()) {
    this.logger.log('Purge des anciens enregistrements Sentinelle...');
    const cutoff12months = new Date(now);
    cutoff12months.setMonth(cutoff12months.getMonth() - 12);

    const cutoff36months = new Date(now);
    cutoff36months.setMonth(cutoff36months.getMonth() - 36);

    const failures: string[] = [];
    const step = async (label: string, run: () => Promise<{ count: number }>) => {
      try {
        return (await run()).count;
      } catch (error) {
        failures.push(label);
        this.logger.error(
          `[ALERTE] Purge Sentinelle en échec (${label}) : ${error instanceof Error ? error.message : String(error)}`,
        );
        return 0;
      }
    };

    // 1. Évacuations de plus de 36 mois et leurs pointages
    await step('pointages évacuation', () =>
      this.prisma.evacuationCheckIn.deleteMany({
        where: { evacuationEvent: { triggeredAt: { lt: cutoff36months } } },
      }),
    );
    const deletedEvents = await step('évacuations', () =>
      this.prisma.evacuationEvent.deleteMany({
        where: { triggeredAt: { lt: cutoff36months } },
      }),
    );

    // 2. Présences de plus de 12 mois qui ne servent plus de preuve
    const deletedRecords = await step('présences', () =>
      this.prisma.occupancyRecord.deleteMany({
        where: {
          checkedInAt: { lt: cutoff12months },
          evacuationCheckins: { none: {} },
        },
      }),
    );

    // 3. Invitations visiteurs de plus de 12 mois
    const deletedInvitations = await step('invitations', () =>
      this.prisma.visitorInvitation.deleteMany({
        where: { createdAt: { lt: cutoff12months } },
      }),
    );

    this.logger.log(
      `Purge Sentinelle ${failures.length ? 'PARTIELLE' : 'complétée'} — ${deletedRecords} présences, ` +
      `${deletedEvents} évacuations, ${deletedInvitations} invitations supprimées`,
    );
    return { deletedRecords, deletedEvents, deletedInvitations, failures };
  }

  // ── Alertes lacunes Sentinelle ────────────────────────────────────────────
  @Cron('*/15 * * * *') // Toutes les 15 minutes
  async checkReadinessGaps() {
    return PlatformMonitor.track('readiness.gaps', () =>
      this.checkReadinessGapsRun(),
    );
  }

  async checkReadinessGapsRun() {
    this.logger.log('Vérification des lacunes de résilience Sentinelle...');

    const CRITICAL_ROLES = ['COORDINATOR', 'FIRST_AIDER'];
    const ROLE_LABELS: Record<string, string> = {
      COORDINATOR: 'Coordonnateur',
      FIRST_AIDER: 'Secouriste',
    };

    // Tous les bâtiments ayant au moins un membre d'urgence configuré
    const buildings = await this.prisma.building.findMany({
      where: {
        employees: {
          some: { isActive: true, isEmergencyMember: true },
        },
      },
      select: {
        id: true,
        name: true,
        organizationId: true,
        clientId: true,
      },
    });

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    for (const building of buildings) {
      try {
        // Membres d'urgence configurés pour les rôles critiques
        const criticalMembers = await this.prisma.buildingEmployee.findMany({
          where: {
            buildingId: building.id,
            isActive: true,
            isEmergencyMember: true,
            emergencyRoles: { some: { role: { in: CRITICAL_ROLES as any } } },
          },
          include: { emergencyRoles: true },
        });

        if (criticalMembers.length === 0) continue;

        // Présents aujourd'hui
        const presentRecords = await this.prisma.occupancyRecord.findMany({
          where: {
            buildingId: building.id,
            status: 'IN',
            type: 'EMPLOYE',
            checkedInAt: { gte: startOfDay },
          },
          select: { employeeId: true },
        });
        const presentIds = new Set(presentRecords.map(r => r.employeeId).filter(Boolean));

        // Identifier les rôles critiques sans aucun membre présent
        const gapRoles: string[] = [];
        for (const roleType of CRITICAL_ROLES) {
          const membersForRole = criticalMembers.filter(m =>
            m.emergencyRoles.some(r => r.role === roleType)
          );
          if (membersForRole.length === 0) continue;
          const anyPresent = membersForRole.some(m => presentIds.has(m.id));
          if (!anyPresent) gapRoles.push(roleType);
        }

        if (gapRoles.length === 0) continue;

        // Une lacune ne compte que si des personnes sont présentes dans le bâtiment :
        // la nuit ou la fin de semaine, un bâtiment vide n'a besoin de personne.
        const occupantsPresent = await this.prisma.occupancyRecord.count({
          where: { buildingId: building.id, status: 'IN', checkedInAt: { gte: startOfDay } },
        });
        if (occupantsPresent === 0) continue;

        // Au plus une alerte par bâtiment et par jour (avant : toutes les heures, 24 h sur 24).
        const alreadyToday = await this.prisma.notification.findFirst({
          where: {
            organizationId: building.organizationId,
            type: 'LACUNE_RESILIENCE',
            link: `/buildings/${building.id}`,
            createdAt: { gte: startOfDay },
          },
          select: { id: true },
        });
        if (alreadyToday) continue;

        // Trouver les ClientUsers du bâtiment
        const clientUsers = await this.prisma.clientUser.findMany({
          where: {
            organizationId: building.organizationId,
            clientId: building.clientId,
            isActive: true,
          },
          select: { id: true, email: true, firstName: true, lastName: true },
        });

        if (clientUsers.length === 0) continue;

        const gapLabels = gapRoles.map(r => ROLE_LABELS[r] || r).join(', ');
        const title = `⚠️ Lacune opérationnelle — ${building.name}`;
        const message = `Des occupants sont présents, mais aucun ${gapLabels} n’est pointé dans le bâtiment.`;

        // Créer une notification in-app pour les ADMIN de l'organisation
        const admins = await this.prisma.user.findMany({
          where: {
            organizationId: building.organizationId,
            role: { in: ['ADMIN', 'SUPER_ADMIN'] },
            isActive: true,
          },
          select: { id: true },
        });

        for (const admin of admins) {
          await this.prisma.notification.create({
            data: {
              userId:         admin.id,
              organizationId: building.organizationId,
              type:           'LACUNE_RESILIENCE',
              title,
              message,
              projectId:      null,
              link:           `/buildings/${building.id}`,
            },
          });
        }

        // Envoyer un courriel aux ClientUsers du bâtiment
        for (const cu of clientUsers) {
          await this.sendGapAlertEmail({
            organizationId: building.organizationId,
            to:           cu.email,
            toName:       `${cu.firstName} ${cu.lastName}`,
            buildingName: building.name,
            gapLabels,
          });
        }

        this.logger.warn(`Lacune résilience détectée — ${building.name} : ${gapLabels}`);
      } catch (e) {
        this.logger.error(`Erreur vérification lacune bâtiment ${building.id}:`, e);
      }
    }
  }

  private async sendGapAlertEmail(data: {
    organizationId: string;
    to: string;
    toName: string;
    buildingName: string;
    gapLabels: string;
  }) {
    if (!(await this.allowExternalEmail(
      data.organizationId,
      'RESILIENCE_GAP_ALERT',
      data.to,
      { buildingName: data.buildingName, gapLabels: data.gapLabels },
    ))) return;
    await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-key': process.env.BREVO_API_KEY || '',
      },
      body: JSON.stringify({
        sender: { name: 'CORO Sentinelle', email: 'info@getcoro.io' },
        to: [{ email: data.to, name: data.toName }],
        subject: `⚠️ Lacune opérationnelle — ${data.buildingName}`,
        htmlContent: `
          <div style="font-family:-apple-system,sans-serif;max-width:600px;margin:0 auto;">
            <div style="background:#2C3E50;padding:24px;border-radius:8px 8px 0 0;">
              <span style="color:#FFFFFF;font-size:28px;font-weight:900;">CO<span style="color:#C0392B;">RO</span></span>
              <span style="color:#ADB5BD;font-size:14px;margin-left:12px;">Sentinelle</span>
            </div>
            <div style="background:#FFFFFF;padding:32px;border:1px solid #E9ECEF;border-radius:0 0 8px 8px;">
              <div style="background:#FEF9E7;border-left:4px solid #F39C12;padding:12px 16px;margin:0 0 20px;border-radius:4px;">
                <p style="margin:0;color:#E67E22;font-weight:700;">⚠️ Lacune opérationnelle détectée</p>
              </div>
              <h2 style="color:#2C3E50;margin:0 0 8px;">${data.buildingName}</h2>
              <p style="color:#6C757D;margin:0 0 20px;">Bonjour ${data.toName},</p>
              <p style="color:#495057;margin:0 0 20px;">
                Aucun <strong>${data.gapLabels}</strong> n'est actuellement enregistré comme présent dans le bâtiment.
                Cette lacune a été détectée automatiquement par CORO Sentinelle.
              </p>
              <a href="https://client.getcoro.io" style="display:inline-block;background:#C0392B;color:#FFFFFF;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:700;">
                Voir la résilience opérationnelle →
              </a>
              <p style="color:#ADB5BD;font-size:12px;margin:24px 0 0;">
                Cette alerte est générée automatiquement. Vous ne recevrez pas d'autre alerte pour ce bâtiment avant 1 heure.
              </p>
            </div>
          </div>
        `,
      }),
    });
  }

  private async sendReminderEmail(data: {
    organizationId: string;
    to: string;
    toName: string;
    projectName: string;
    clientName: string;
    buildingName: string;
    daysSince: number;
    isUrgent: boolean;
    isConseiller: boolean;
  }) {
    const subject = data.isUrgent
      ? `⚠️ Rappel urgent — Document en attente de signature depuis ${data.daysSince} jours`
      : `📋 Rappel — Document en attente de signature (${data.daysSince} jours)`;

    const urgentBanner = data.isUrgent
      ? `<div style="background:#FDEDEC;border-left:4px solid #C0392B;padding:12px 16px;margin:0 0 20px;border-radius:4px;">
           <p style="margin:0;color:#C0392B;font-weight:700;">⚠️ Ce document attend la signature depuis ${data.daysSince} jours.</p>
         </div>`
      : '';

    const conseillierNote = !data.isConseiller
      ? `<p style="color:#6C757D;font-size:13px;margin:16px 0 0;padding:12px;background:#F8F9FA;border-radius:4px;">
           Note administrateur : Ce document n'a toujours pas été signé après ${data.daysSince} jours. Un suivi avec le conseiller responsable est recommandé.
         </p>`
      : '';

    if (!(await this.allowExternalEmail(
      data.organizationId,
      'SIGNATURE_REMINDER',
      data.to,
      { projectName: data.projectName, daysSince: data.daysSince },
    ))) return;

    await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-key': process.env.BREVO_API_KEY || '',
      },
      body: JSON.stringify({
        sender: { name: 'CORO', email: 'info@getcoro.io' },
        to: [{ email: data.to, name: data.toName }],
        subject,
        htmlContent: `
          <div style="font-family:-apple-system,sans-serif;max-width:600px;margin:0 auto;">
            <div style="background:#2C3E50;padding:24px;border-radius:8px 8px 0 0;">
              <span style="color:#FFFFFF;font-size:28px;font-weight:900;">CO<span style="color:#C0392B;">RO</span></span>
            </div>
            <div style="background:#FFFFFF;padding:32px;border:1px solid #E9ECEF;border-radius:0 0 8px 8px;">
              <h2 style="color:#2C3E50;margin:0 0 8px;">Document en attente de signature</h2>
              <p style="color:#6C757D;margin:0 0 20px;">Bonjour ${data.toName},</p>
              ${urgentBanner}
              <div style="background:#F8F9FA;border-radius:8px;padding:20px;margin:0 0 24px;">
                <p style="margin:0 0 6px;font-size:14px;color:#6C757D;">Document</p>
                <p style="margin:0 0 12px;font-size:16px;font-weight:700;color:#2C3E50;">${data.projectName}</p>
                <p style="margin:0 0 4px;font-size:14px;color:#6C757D;">Client : <span style="color:#2C3E50;">${data.clientName}</span></p>
                <p style="margin:0;font-size:14px;color:#6C757D;">Bâtiment : <span style="color:#2C3E50;">${data.buildingName}</span></p>
              </div>
              <p style="color:#6C757D;margin:0 0 20px;">Ce document a été exporté il y a <strong>${data.daysSince} jours</strong> et attend toujours la signature de votre client dans le portail.</p>
              <a href="https://app.getcoro.io/projects" style="display:inline-block;background:#C0392B;color:#FFFFFF;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:700;">
                Voir le projet →
              </a>
              ${conseillierNote}
            </div>
          </div>
        `,
      }),
    });
  }
}
