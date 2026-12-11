import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { isValidPinFormat, pinDigest } from './sentinelle-pin';
import {
  isOfflineSignatureValid,
  isWithinOfflineWindow,
  offlineDisplayKey,
  offlineEventFields,
  parseOfflineChallenge,
} from './presence-offline';
import { kioskPinSealPublicKey, openSealedPin } from './kiosk-pin-seal';

const CHALLENGE_TTL_MS = 45_000;
const TRANSACTION_TTL_MS = 5 * 60_000;
const DEVICE_TTL_MS = 30 * 24 * 60 * 60_000;
// Audit M5-02 : un NIP à 4 chiffres ne résiste pas à des essais répétés sur
// de nombreuses transactions. Au-delà de ce nombre d'échecs sur un bâtiment
// dans la fenêtre glissante, la saisie du NIP est suspendue pour ce
// bâtiment (la reconnaissance d'appareil et le QR personnel restent actifs).
export const BUILDING_PIN_FAILURE_LIMIT = 20;
export const BUILDING_PIN_FAILURE_WINDOW_MS = 15 * 60_000;
// Grands bâtiments : à l'heure de pointe, les fautes de frappe honnêtes de
// centaines de personnes ne doivent pas suspendre le NIP de tout le monde.
// Le seuil croît avec l'effectif (2 % des personnes actives), plafonné.
export const BUILDING_PIN_FAILURE_LIMIT_MAX = 100;
export function buildingPinFailureLimit(activeEmployees: number) {
  const scaled = Math.ceil(Math.max(0, activeEmployees) * 0.02);
  return Math.min(BUILDING_PIN_FAILURE_LIMIT_MAX, Math.max(BUILDING_PIN_FAILURE_LIMIT, scaled));
}

const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');

@Injectable()
export class PresenceFlowService {
  private readonly logger = new Logger(PresenceFlowService.name);

  constructor(private readonly prisma: PrismaService) {}

  private async assertBuildingPinNotLocked(buildingId: string, now: Date) {
    const recent = await this.prisma.presenceSession.aggregate({
      where: {
        buildingId,
        createdAt: { gte: new Date(now.getTime() - BUILDING_PIN_FAILURE_WINDOW_MS) },
        failedAttempts: { gt: 0 },
      },
      _sum: { failedAttempts: true },
    });
    const failures = recent._sum.failedAttempts ?? 0;
    if (failures < BUILDING_PIN_FAILURE_LIMIT) return;
    const activeEmployees = await this.prisma.buildingEmployee.count({
      where: { buildingId, isActive: true },
    });
    if (failures >= buildingPinFailureLimit(activeEmployees)) {
      this.logger.warn(
        `[ALERTE] Saisie NIP suspendue pour le bâtiment ${buildingId} : ${failures} échecs en 15 minutes.`,
      );
      throw new HttpException(
        'Trop d\'essais de NIP sur cette borne. Réessayez dans 15 minutes ou utilisez votre code QR personnel.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async issueChallenge(publicToken: string) {
    const display = await this.resolveDisplay(publicToken);
    const challenge = randomBytes(32).toString('base64url');
    const now = new Date();
    const challengeExpiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);
    const transactionExpiresAt = new Date(now.getTime() + TRANSACTION_TTL_MS);
    await this.prisma.presenceSession.updateMany({
      where: {
        buildingId: display.buildingId,
        status: { in: ['ISSUED', 'STARTED', 'IDENTIFIED'] },
        transactionExpiresAt: { lt: now },
      },
      data: { status: 'EXPIRED' },
    });
    const session = await this.prisma.presenceSession.create({
      data: {
        buildingId: display.buildingId,
        organizationId: display.organizationId,
        kioskTokenId: display.id,
        entryLabel: display.label,
        challengeHash: digest(challenge),
        challengeExpiresAt,
        transactionExpiresAt,
      },
      select: { id: true },
    });
    // Clé du mode dégradé : la borne la garde pour signer ses QR si son
    // réseau tombe. Même portée que le jeton de l'écran qui l'obtient.
    const offlineKey = offlineDisplayKey(display.id, display.publicToken);
    return {
      sessionId: session.id,
      challenge,
      challengeExpiresAt,
      rotationSeconds: 30,
      serverTime: now.toISOString(),
      offline: offlineKey ? { displayRef: display.id, key: offlineKey } : null,
    };
  }

  // QR fabriqué par la borne hors ligne, présenté par un téléphone qui a du
  // réseau. Crée directement une transaction démarrée.
  async startOffline(challenge: string, deviceToken?: string) {
    const parsed = parseOfflineChallenge(challenge);
    if (!parsed) throw new BadRequestException('QR incomplet');
    const now = new Date();
    const display = await this.resolveDisplayByRef(parsed.displayRef);
    const key = display ? offlineDisplayKey(display.id, display.publicToken) : null;
    if (
      !display ||
      !key ||
      !isOfflineSignatureValid(key, parsed) ||
      !isWithinOfflineWindow(parsed.issuedAt, now.getTime())
    ) {
      throw new UnauthorizedException('Ce QR est expiré ou a déjà été utilisé');
    }
    let sessionId: string;
    try {
      const created = await this.prisma.presenceSession.create({
        data: {
          buildingId: display.buildingId,
          organizationId: display.organizationId,
          kioskTokenId: display.id,
          entryLabel: display.label,
          challengeHash: digest(challenge),
          challengeExpiresAt: now,
          transactionExpiresAt: new Date(now.getTime() + TRANSACTION_TTL_MS),
          status: 'STARTED',
          startedAt: now,
          issuedOffline: true,
        },
        select: { id: true },
      });
      sessionId = created.id;
    } catch (error: any) {
      // Empreinte déjà vue : le QR a déjà servi.
      if (error?.code === 'P2002') {
        throw new UnauthorizedException('Ce QR est expiré ou a déjà été utilisé');
      }
      throw error;
    }
    this.logger.log(
      `[SENTINELLE] QR hors ligne accepté (bâtiment ${display.buildingId}, écran ${display.id}).`,
    );
    return this.openStartedSession(sessionId, now, deviceToken);
  }

  async start(sessionId: string, challenge: string, deviceToken?: string) {
    if (!sessionId || !challenge) throw new BadRequestException('QR incomplet');
    const now = new Date();
    const claimed = await this.prisma.presenceSession.updateMany({
      where: {
        id: sessionId,
        challengeHash: digest(challenge),
        status: 'ISSUED',
        challengeExpiresAt: { gte: now },
      },
      data: { status: 'STARTED', startedAt: now },
    });
    if (claimed.count !== 1) {
      throw new UnauthorizedException('Ce QR est expiré ou a déjà été utilisé');
    }
    return this.openStartedSession(sessionId, now, deviceToken);
  }

  private async openStartedSession(sessionId: string, now: Date, deviceToken?: string) {
    const session = await this.prisma.presenceSession.findUnique({
      where: { id: sessionId },
      include: { building: { select: { name: true } } },
    });
    if (!session) throw new NotFoundException('Transaction introuvable');

    let recognized: null | {
      firstName: string;
      lastName: string;
      action: 'CHECK_IN' | 'CHECK_OUT';
    } = null;
    if (deviceToken) {
      const device = await this.prisma.presenceDeviceSession.findFirst({
        where: {
          tokenHash: digest(deviceToken),
          buildingId: session.buildingId,
          revokedAt: null,
          expiresAt: { gt: now },
          employee: { isActive: true },
        },
        include: { employee: true },
      });
      if (device) {
        const action = await this.resolveAction(device.employeeId);
        await this.prisma.$transaction([
          this.prisma.presenceSession.update({
            where: { id: session.id },
            data: {
              employeeId: device.employeeId,
              intendedAction: action,
              identifiedAt: now,
              status: 'IDENTIFIED',
            },
          }),
          this.prisma.presenceDeviceSession.update({
            where: { id: device.id },
            data: { lastUsedAt: now },
          }),
        ]);
        recognized = {
          firstName: device.employee.firstName,
          lastName: device.employee.lastName,
          action,
        };
      }
    }

    return {
      sessionId: session.id,
      buildingName: session.building.name,
      entryLabel: session.entryLabel,
      transactionExpiresAt: session.transactionExpiresAt,
      issuedOffline: session.issuedOffline === true,
      recognized,
    };
  }

  async identify(sessionId: string, pin: string) {
    if (!isValidPinFormat(pin)) throw new BadRequestException('PIN invalide');
    const now = new Date();
    const session = await this.prisma.presenceSession.findFirst({
      where: {
        id: sessionId,
        status: { in: ['STARTED', 'IDENTIFIED'] },
        failedAttempts: { lt: 5 },
        transactionExpiresAt: { gt: now },
      },
      include: { building: { select: { name: true } } },
    });
    if (!session) throw new UnauthorizedException('Transaction expirée ou invalide');
    await this.assertBuildingPinNotLocked(session.buildingId, now);
    // Empreinte à clé d'abord ; un ancien NIP encore en clair est accepté puis
    // converti immédiatement (audit M5-02).
    const digest = pinDigest(session.buildingId, pin);
    const employee = await this.prisma.buildingEmployee.findFirst({
      where: {
        buildingId: session.buildingId,
        organizationId: session.organizationId,
        isActive: true,
        OR: digest ? [{ pinHash: digest }, { pin, pinHash: null }] : [{ pin }],
      },
    });
    if (employee && digest && !employee.pinHash && employee.pin === pin) {
      await this.prisma.buildingEmployee
        .updateMany({
          where: { id: employee.id, pin, pinHash: null },
          data: { pinHash: digest, pin: null },
        })
        .catch(() => undefined);
    }
    if (!employee) {
      const failed = await this.prisma.presenceSession.update({
        where: { id: session.id },
        data: { failedAttempts: { increment: 1 } },
        select: { failedAttempts: true },
      });
      if (failed.failedAttempts >= 5) {
        await this.prisma.presenceSession.update({
          where: { id: session.id },
          data: { status: 'EXPIRED' },
        });
      }
      throw new UnauthorizedException('PIN invalide');
    }
    const action = await this.resolveAction(employee.id);
    await this.prisma.presenceSession.update({
      where: { id: session.id },
      data: {
        employeeId: employee.id,
        intendedAction: action,
        identifiedAt: now,
        status: 'IDENTIFIED',
      },
    });
    return {
      firstName: employee.firstName,
      lastName: employee.lastName,
      buildingName: session.building.name,
      entryLabel: session.entryLabel,
      action,
    };
  }

  async confirm(
    sessionId: string,
    action: 'CHECK_IN' | 'CHECK_OUT',
    idempotencyKey: string,
    rememberDevice: boolean,
  ) {
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(idempotencyKey || '')) {
      throw new BadRequestException('Clé de répétition invalide');
    }
    if (action !== 'CHECK_IN' && action !== 'CHECK_OUT')
      throw new BadRequestException('Action invalide');
    const prior = await this.prisma.presenceSession.findFirst({
      where: { id: sessionId, idempotencyKey },
      include: { employee: true },
    });
    if (
      prior?.status === 'COMPLETED' &&
      prior.idempotencyKey === idempotencyKey
    ) {
      return this.completedResponse(prior, undefined);
    }

    let deviceToken: string | undefined;
    const result = await this.prisma.$transaction(async (tx: any) => {
      const session = await tx.presenceSession.findFirst({
        where: {
          id: sessionId,
          status: 'IDENTIFIED',
          employee: { isActive: true },
          transactionExpiresAt: { gt: new Date() },
        },
        include: { employee: true, building: { select: { name: true } } },
      });
      if (!session?.employee || session.intendedAction !== action) {
        throw new ConflictException(
          'L’action ne correspond plus à l’état confirmé',
        );
      }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${session.employeeId}))`;
      const open = await tx.occupancyRecord.findFirst({
        where: { employeeId: session.employeeId, status: 'IN' },
        orderBy: { checkedInAt: 'desc' },
      });
      let occupancyRecordId: string | null = open?.id ?? null;
      if (action === 'CHECK_IN') {
        if (!open) {
          const created = await tx.occupancyRecord.create({
            data: {
              buildingId: session.buildingId,
              organizationId: session.organizationId,
              type: 'EMPLOYE',
              status: 'IN',
              firstName: session.employee.firstName,
              lastName: session.employee.lastName,
              floor: session.employee.floor ?? undefined,
              company: session.employee.company ?? undefined,
              employeeId: session.employeeId,
            },
          });
          occupancyRecordId = created.id;
        }
      } else {
        if (!open)
          throw new ConflictException(
            'La personne est déjà enregistrée comme sortie',
          );
        await tx.occupancyRecord.update({
          where: { id: open.id },
          data: {
            status: 'OUT',
            checkedOutAt: new Date(),
            checkoutSource: 'MANUAL',
          },
        });
      }
      const completed = await tx.presenceSession.update({
        where: { id: session.id },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          idempotencyKey,
          occupancyRecordId,
        },
        include: { employee: true, building: { select: { name: true } } },
      });
      if (rememberDevice) {
        deviceToken = randomBytes(32).toString('base64url');
        await tx.presenceDeviceSession.create({
          data: {
            tokenHash: digest(deviceToken),
            employeeId: session.employeeId,
            buildingId: session.buildingId,
            organizationId: session.organizationId,
            expiresAt: new Date(Date.now() + DEVICE_TTL_MS),
          },
        });
      }
      return completed;
    });
    return this.completedResponse(result, deviceToken);
  }

  /**
   * Reconnaît un employé du bâtiment hors de la borne (point de
   * rassemblement) : téléphone déjà reconnu, sinon NIP. Un NIP faux compte
   * dans le blocage anti-essais du bâtiment, comme à la borne.
   */
  async identifyEmployeeForBuilding(
    building: { id: string; organizationId: string },
    credentials: { deviceToken?: string; pin?: string },
    context: { label: string; kioskRef: string },
  ): Promise<{ id: string; firstName: string; lastName: string } | null> {
    const now = new Date();
    if (credentials.deviceToken) {
      const device = await this.prisma.presenceDeviceSession.findFirst({
        where: {
          tokenHash: digest(credentials.deviceToken),
          buildingId: building.id,
          revokedAt: null,
          expiresAt: { gt: now },
          employee: { isActive: true },
        },
        include: { employee: true },
      });
      if (device) {
        await this.prisma.presenceDeviceSession
          .update({ where: { id: device.id }, data: { lastUsedAt: now } })
          .catch(() => undefined);
        return { id: device.employee.id, firstName: device.employee.firstName, lastName: device.employee.lastName };
      }
    }
    if (credentials.pin === undefined) return null;
    if (!isValidPinFormat(credentials.pin)) throw new BadRequestException('NIP invalide');
    await this.assertBuildingPinNotLocked(building.id, now);
    const hashed = pinDigest(building.id, credentials.pin);
    const employee = await this.prisma.buildingEmployee.findFirst({
      where: {
        buildingId: building.id,
        organizationId: building.organizationId,
        isActive: true,
        OR: hashed ? [{ pinHash: hashed }, { pin: credentials.pin, pinHash: null }] : [{ pin: credentials.pin }],
      },
    });
    if (!employee) {
      // Trace de l'échec : alimente le blocage anti-essais du bâtiment.
      await this.prisma.presenceSession.create({
        data: {
          buildingId: building.id,
          organizationId: building.organizationId,
          kioskTokenId: context.kioskRef,
          entryLabel: context.label,
          challengeHash: digest(`pin-failure:${randomBytes(16).toString('hex')}`),
          challengeExpiresAt: now,
          transactionExpiresAt: now,
          status: 'EXPIRED',
          failedAttempts: 1,
        },
      });
      throw new UnauthorizedException('NIP invalide');
    }
    return { id: employee.id, firstName: employee.firstName, lastName: employee.lastName };
  }

  // ── Panne totale : pointage employé sur la borne ─────────────────────────
  //
  // Sans aucun réseau, l'employé choisit son nom sur la borne, indique
  // entrée ou sortie et tape son NIP (scellé sur la borne). Le pointage est
  // vérifié ici au retour du réseau. NIP faux : l'entrée reste au registre,
  // marquée « non vérifiée » (mieux vaut compter une personne de trop) ; une
  // sortie non vérifiée n'est pas appliquée.

  private async resolveKiosk(kioskToken: unknown) {
    if (typeof kioskToken !== 'string' || !kioskToken) throw new NotFoundException('Borne invalide');
    const kiosk = await this.prisma.buildingKioskToken.findFirst({
      where: { token: kioskToken, isActive: true },
      include: { building: { select: { organizationId: true } } },
    });
    if (!kiosk) throw new NotFoundException('Borne invalide');
    return kiosk;
  }

  /** Liste gardée par la borne pour la panne totale : prénom, initiale, étage. */
  async offlineRoster(kioskToken: string) {
    const kiosk = await this.resolveKiosk(kioskToken);
    const employees = await this.prisma.buildingEmployee.findMany({
      where: { buildingId: kiosk.buildingId, isActive: true },
      select: { id: true, firstName: true, lastName: true, floor: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      take: 3000,
    });
    return {
      generatedAt: new Date().toISOString(),
      sealKey: kioskPinSealPublicKey(),
      employees: employees.map((e: any) => ({
        ref: e.id,
        label: `${e.firstName} ${String(e.lastName || '').charAt(0).toUpperCase()}.`,
        floor: e.floor || null,
      })),
    };
  }

  async recordOfflineKioskPresence(body: any) {
    const clientEventId = typeof body?.clientEventId === 'string' ? body.clientEventId : '';
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(clientEventId)) throw new BadRequestException('Pointage invalide');
    const action = body?.action;
    if (action !== 'CHECK_IN' && action !== 'CHECK_OUT') throw new BadRequestException('Action invalide');
    if (typeof body?.employeeRef !== 'string' || !/^[0-9a-f-]{36}$/.test(body.employeeRef)) {
      throw new BadRequestException('Personne invalide');
    }
    const kiosk = await this.resolveKiosk(body?.kioskToken);

    const prior = await this.prisma.presenceSession.findFirst({
      where: { idempotencyKey: clientEventId },
      select: { buildingId: true, status: true, intendedAction: true },
    });
    if (prior) {
      if (prior.buildingId !== kiosk.buildingId) throw new ConflictException('Pointage déjà transmis');
      return { verified: prior.status === 'COMPLETED', action: prior.intendedAction, duplicate: true };
    }

    const employee = await this.prisma.buildingEmployee.findFirst({
      where: {
        id: body.employeeRef,
        buildingId: kiosk.buildingId,
        organizationId: kiosk.building.organizationId,
        isActive: true,
      },
    });
    if (!employee) throw new NotFoundException('Personne introuvable');

    const now = new Date();
    const { occurredAt } = offlineEventFields(body, now);
    let locked = false;
    try {
      await this.assertBuildingPinNotLocked(kiosk.buildingId, now);
    } catch {
      locked = true;
    }
    const pin = openSealedPin(body?.sealedPin, clientEventId);
    let verified = false;
    if (!locked && pin && isValidPinFormat(pin)) {
      const expected = pinDigest(kiosk.buildingId, pin);
      verified = employee.pinHash
        ? !!expected && employee.pinHash === expected
        : !!employee.pin && employee.pin === pin;
    }

    const displayRef = `legacy:${kiosk.id}`;
    try {
      const outcome = await this.prisma.$transaction(async (tx: any) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${employee.id}))`;
        const open = await tx.occupancyRecord.findFirst({
          where: { employeeId: employee.id, status: 'IN' },
          orderBy: { checkedInAt: 'desc' },
        });
        let occupancyRecordId: string | null = open?.id ?? null;
        let applied = false;
        if (action === 'CHECK_IN' && !open) {
          const created = await tx.occupancyRecord.create({
            data: {
              buildingId: kiosk.buildingId,
              organizationId: kiosk.building.organizationId,
              type: 'EMPLOYE',
              status: 'IN',
              firstName: employee.firstName,
              lastName: employee.lastName,
              floor: employee.floor ?? undefined,
              company: employee.company ?? undefined,
              employeeId: employee.id,
              checkedInAt: occurredAt,
              clientEventId,
              recordedOffline: true,
              identityUnverified: !verified,
            },
          });
          occupancyRecordId = created.id;
          applied = true;
        } else if (action === 'CHECK_OUT' && open && verified) {
          await tx.occupancyRecord.update({
            where: { id: open.id },
            data: {
              status: 'OUT',
              checkedOutAt:
                occurredAt.getTime() < new Date(open.checkedInAt).getTime() ? new Date(open.checkedInAt) : occurredAt,
              checkoutSource: 'KIOSK_OFFLINE',
            },
          });
          applied = true;
        }
        await tx.presenceSession.create({
          data: {
            buildingId: kiosk.buildingId,
            organizationId: kiosk.building.organizationId,
            kioskTokenId: displayRef,
            entryLabel: 'Borne (panne réseau)',
            challengeHash: digest(`offline-kiosk:${clientEventId}`),
            challengeExpiresAt: now,
            transactionExpiresAt: now,
            startedAt: now,
            identifiedAt: verified ? now : null,
            completedAt: verified ? now : null,
            status: verified ? 'COMPLETED' : 'EXPIRED',
            employeeId: employee.id,
            intendedAction: action,
            idempotencyKey: clientEventId,
            occupancyRecordId,
            failedAttempts: verified ? 0 : 1,
            issuedOffline: true,
          },
        });
        return { applied };
      });
      if (!verified) {
        this.logger.warn(
          `[SENTINELLE] Pointage de borne hors ligne non vérifié (bâtiment ${kiosk.buildingId}, ${action}).`,
        );
      }
      return { verified, action, applied: outcome.applied, duplicate: false };
    } catch (error: any) {
      if (error?.code === 'P2002') {
        return { verified: false, action, applied: false, duplicate: true };
      }
      throw error;
    }
  }

  async forgetDevice(deviceToken?: string) {
    if (!deviceToken) return { forgotten: true };
    await this.prisma.presenceDeviceSession.updateMany({
      where: { tokenHash: digest(deviceToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { forgotten: true };
  }

  async createDisplay(buildingId: string, organizationId: string, label: string) {
    const building = await this.prisma.building.findFirst({
      where: { id: buildingId, organizationId, isActive: true },
    });
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    const safeLabel = String(label || '').trim();
    if (safeLabel.length < 2 || safeLabel.length > 80) throw new BadRequestException('Nom d’entrée invalide');
    return this.prisma.presenceKioskDisplay.create({
      data: { buildingId, organizationId, label: safeLabel },
      select: { id: true, label: true, publicToken: true, isActive: true },
    });
  }

  async listDisplays(buildingId: string, organizationId: string) {
    const building = await this.prisma.building.findFirst({
      where: { id: buildingId, organizationId },
    });
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    return this.prisma.presenceKioskDisplay.findMany({
      where: { buildingId, organizationId },
      select: {
        id: true,
        label: true,
        publicToken: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  private async resolveDisplay(publicToken: string) {
    const display = await this.prisma.presenceKioskDisplay.findFirst({
      where: { publicToken, isActive: true },
    });
    if (display) return display;
    const legacy = await this.prisma.buildingKioskToken.findFirst({
      where: { token: publicToken, isActive: true },
      include: { building: { select: { organizationId: true } } },
    });
    if (!legacy) throw new NotFoundException('Borne invalide');
    return {
      id: `legacy:${legacy.id}`,
      buildingId: legacy.buildingId,
      organizationId: legacy.building.organizationId,
      label: 'Entrée principale',
      publicToken: legacy.token,
    };
  }

  private async resolveDisplayByRef(displayRef: string) {
    if (displayRef.startsWith('legacy:')) {
      const legacy = await this.prisma.buildingKioskToken.findFirst({
        where: { id: displayRef.slice('legacy:'.length), isActive: true },
        include: { building: { select: { organizationId: true } } },
      });
      if (!legacy) return null;
      return {
        id: displayRef,
        buildingId: legacy.buildingId,
        organizationId: legacy.building.organizationId,
        label: 'Entrée principale',
        publicToken: legacy.token,
      };
    }
    return this.prisma.presenceKioskDisplay.findFirst({
      where: { id: displayRef, isActive: true },
    });
  }

  private async resolveAction(employeeId: string): Promise<'CHECK_IN' | 'CHECK_OUT'> {
    const open = await this.prisma.occupancyRecord.findFirst({
      where: { employeeId, status: 'IN' },
      select: { id: true },
    });
    return open ? 'CHECK_OUT' : 'CHECK_IN';
  }

  private completedResponse(session: any, deviceToken?: string) {
    return {
      action: session.intendedAction,
      employee: session.employee
        ? {
            firstName: session.employee.firstName,
            lastName: session.employee.lastName,
          }
        : undefined,
      occupancyRecordId: session.occupancyRecordId,
      completedAt: session.completedAt,
      deviceToken,
    };
  }
}
