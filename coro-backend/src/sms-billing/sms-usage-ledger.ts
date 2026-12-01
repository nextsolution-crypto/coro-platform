import { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

/** Opérations jamais facturées (tests contrôlés de la plateforme). */
export const SMS_UNBILLED_OPERATIONS = new Set(['POPULATION_CONTROLLED_LIVE_TEST']);

// Alphabet GSM 03.38 de base et extension (comptée double).
const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXTENDED = '^{}\\[~]|€\f';

/** Nombre de segments SMS d'un message (estimation si le fournisseur ne le donne pas). */
export function estimateSmsSegments(content: string): number {
  const chars = Array.from(content ?? '');
  if (!chars.length) return 1;
  let gsm = true;
  let units = 0;
  for (const c of chars) {
    if (GSM_BASIC.includes(c)) units += 1;
    else if (GSM_EXTENDED.includes(c)) units += 2;
    else {
      gsm = false;
      break;
    }
  }
  if (!gsm) return chars.length <= 70 ? 1 : Math.ceil(chars.length / 67);
  return units <= 160 ? 1 : Math.ceil(units / 153);
}

function positiveNumber(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

/** Origine d'un SMS : le bâtiment (ou l'incident, dont on déduit le bâtiment). */
export type SmsUsageContext = { buildingId?: string | null; incidentEventId?: string | null };

/**
 * Journal d'usage des SMS acceptés par Brevo, par organisation. Branché au
 * démarrage (comme PlatformMonitor) ; l'écriture ne bloque jamais l'envoi :
 * une erreur est seulement journalisée.
 */
export class SmsUsageLedger {
  private static prisma: PrismaService | null = null;
  private static readonly logger = new Logger('SmsUsageLedger');

  static attach(prisma: PrismaService) {
    SmsUsageLedger.prisma = prisma;
  }

  static detach() {
    SmsUsageLedger.prisma = null;
  }

  static record(input: {
    organizationId?: string | null;
    operation: string;
    content: string;
    providerBody?: unknown;
    context?: SmsUsageContext;
  }): void {
    const prisma = SmsUsageLedger.prisma;
    if (!prisma || !input.organizationId) return;
    const body = (input.providerBody ?? {}) as Record<string, unknown>;
    const segments =
      positiveNumber(body.smsCount) ?? estimateSmsSegments(input.content);
    const credits = positiveNumber(body.usedCredits);
    const messageId = body.messageId ?? body.message_id ?? body.reference ?? null;
    const organizationId = input.organizationId;
    void SmsUsageLedger.resolveOrigin(prisma, organizationId, input.context)
      .then((origin) =>
        prisma.smsUsageEvent.create({
          data: {
            organizationId,
            ...origin,
            operation: input.operation.slice(0, 80),
            segments: Math.round(segments),
            credits: credits === null ? null : credits.toFixed(4),
            providerMessageId: messageId === null ? null : String(messageId).slice(0, 120),
          },
        }),
      )
      .catch((error: unknown) =>
        SmsUsageLedger.logger.warn(
          `Usage SMS non journalisé : ${error instanceof Error ? error.message : 'erreur'}`,
        ),
      );
  }

  /** Retrouve bâtiment et client (même organisation) à partir du contexte. */
  private static async resolveOrigin(
    prisma: PrismaService,
    organizationId: string,
    context?: SmsUsageContext,
  ) {
    const incidentEventId = context?.incidentEventId ?? null;
    let buildingId = context?.buildingId ?? null;
    try {
      if (!buildingId && incidentEventId) {
        const incident = await prisma.incidentEvent.findUnique({ where: { id: incidentEventId }, select: { buildingId: true } });
        buildingId = incident?.buildingId ?? null;
      }
      if (buildingId) {
        const building = await prisma.building.findFirst({ where: { id: buildingId, organizationId }, select: { id: true, clientId: true } });
        if (building) return { buildingId: building.id, clientId: building.clientId ?? null, incidentEventId };
      }
    } catch {
      // Origine inconnue : le SMS reste compté pour l'organisation.
    }
    return { buildingId: null, clientId: null, incidentEventId };
  }
}
