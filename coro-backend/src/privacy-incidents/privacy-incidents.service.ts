import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AdminAuditService } from '../admin-audit/admin-audit.service';

export const PRIVACY_RISK_VALUES = ['UNDETERMINED', 'NO', 'YES'] as const;
export const PRIVACY_STATUS_VALUES = ['OPEN', 'CLOSED'] as const;
/** Durée minimale de conservation d'une entrée du registre (Règlement, art. 11 : 5 ans). */
export const PRIVACY_RETENTION_YEARS = 5;

export interface PrivacyIncidentInput {
  discoveredAt?: string;
  occurredFrom?: string | null;
  occurredTo?: string | null;
  occurredDateUnknown?: boolean;
  circumstances?: string;
  informationConcerned?: string;
  informationUnknownReason?: string | null;
  personsAffected?: number | null;
  personsAffectedEstimated?: boolean;
  organizationId?: string | null;
  seriousRisk?: string;
  riskAssessment?: string | null;
  caiNotifiedAt?: string | null;
  personsNotifiedAt?: string | null;
  publicNoticeAt?: string | null;
  publicNoticeReason?: string | null;
  measures?: string | null;
  status?: string;
}

const DATE_FIELDS = ['discoveredAt', 'occurredFrom', 'occurredTo', 'caiNotifiedAt', 'personsNotifiedAt', 'publicNoticeAt'] as const;
const TEXT_FIELDS = ['circumstances', 'informationConcerned', 'informationUnknownReason', 'riskAssessment', 'publicNoticeReason', 'measures'] as const;

function toDate(value: unknown, field: string): Date | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value) || Number.isNaN(new Date(value).getTime())) {
    throw new BadRequestException(`Date invalide : ${field}.`);
  }
  return new Date(value.length === 10 ? `${value}T12:00:00-05:00` : value);
}

export function retentionUntil(discoveredAt: Date): Date {
  const d = new Date(discoveredAt);
  d.setFullYear(d.getFullYear() + PRIVACY_RETENTION_YEARS);
  return d;
}

/** Éléments que le registre doit contenir et qui manquent encore (pour guider la saisie). */
export function missingRegisterElements(i: {
  informationConcerned: string; informationUnknownReason: string | null; occurredFrom: Date | null; occurredDateUnknown: boolean;
  personsAffected: number | null; seriousRisk: string; riskAssessment: string | null; caiNotifiedAt: Date | null;
  personsNotifiedAt: Date | null; measures: string | null;
}): string[] {
  const missing: string[] = [];
  if (!i.occurredFrom && !i.occurredDateUnknown) missing.push('date ou période de l’incident');
  if (i.personsAffected === null) missing.push('nombre de personnes concernées (ou approximation)');
  if (i.seriousRisk === 'UNDETERMINED') missing.push('évaluation du risque de préjudice sérieux');
  if (i.seriousRisk !== 'UNDETERMINED' && !i.riskAssessment) missing.push('justification de l’évaluation du risque');
  if (i.seriousRisk === 'YES' && !i.caiNotifiedAt) missing.push('date d’avis à la Commission d’accès à l’information');
  if (i.seriousRisk === 'YES' && !i.personsNotifiedAt) missing.push('date d’avis aux personnes concernées');
  if (!i.measures) missing.push('mesures prises pour diminuer le risque');
  return missing;
}

@Injectable()
export class PrivacyIncidentsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AdminAuditService) {}

  private normalize(input: PrivacyIncidentInput, creating: boolean) {
    const data: Record<string, unknown> = {};
    for (const f of DATE_FIELDS) if (f in input) data[f] = toDate((input as any)[f], f);
    for (const f of TEXT_FIELDS) if (f in input) {
      const v = (input as any)[f];
      if (v !== null && typeof v !== 'string') throw new BadRequestException(`Texte invalide : ${f}.`);
      const t = v === null ? null : v.trim();
      if (t && t.length > 8000) throw new BadRequestException(`Texte trop long : ${f}.`);
      data[f] = t || null;
    }
    if ('occurredDateUnknown' in input) data.occurredDateUnknown = !!input.occurredDateUnknown;
    if ('personsAffectedEstimated' in input) data.personsAffectedEstimated = !!input.personsAffectedEstimated;
    if ('personsAffected' in input) {
      const n = input.personsAffected;
      if (n !== null && (!Number.isInteger(n) || (n as number) < 0)) throw new BadRequestException('Nombre de personnes invalide.');
      data.personsAffected = n;
    }
    if ('organizationId' in input) data.organizationId = input.organizationId || null;
    if ('seriousRisk' in input) {
      if (!PRIVACY_RISK_VALUES.includes(input.seriousRisk as any)) throw new BadRequestException('Évaluation du risque invalide.');
      data.seriousRisk = input.seriousRisk;
    }
    if ('status' in input) {
      if (!PRIVACY_STATUS_VALUES.includes(input.status as any)) throw new BadRequestException('Statut invalide.');
      data.status = input.status;
    }
    if (creating) {
      if (!data.discoveredAt) throw new BadRequestException('Date de prise de connaissance obligatoire.');
      if (!data.circumstances) throw new BadRequestException('Description des circonstances obligatoire.');
      if (!data.informationConcerned) throw new BadRequestException('Renseignements visés obligatoires (ou « inconnus » avec la raison).');
    } else {
      if ('discoveredAt' in data && !data.discoveredAt) throw new BadRequestException('Date de prise de connaissance obligatoire.');
      if ('circumstances' in data && !data.circumstances) throw new BadRequestException('Description des circonstances obligatoire.');
      if ('informationConcerned' in data && !data.informationConcerned) throw new BadRequestException('Renseignements visés obligatoires.');
    }
    return data;
  }

  private present<T extends { discoveredAt: Date }>(row: T) {
    return { ...row, retentionUntil: retentionUntil(row.discoveredAt), missing: missingRegisterElements(row as any) };
  }

  async list() {
    const rows = await this.prisma.privacyIncident.findMany({ orderBy: { discoveredAt: 'desc' } });
    return rows.map((r) => this.present(r));
  }

  async create(input: PrivacyIncidentInput, actorUserId: string) {
    const data = this.normalize(input, true);
    return this.prisma.$transaction(async (tx) => {
      const year = (data.discoveredAt as Date).getFullYear();
      const count = await tx.privacyIncident.count({ where: { reference: { startsWith: `IC-${year}-` } } });
      const reference = `IC-${year}-${String(count + 1).padStart(3, '0')}`;
      const created = await tx.privacyIncident.create({
        data: { ...(data as any), reference, createdById: actorUserId, updatedById: actorUserId,
          ...(data.status === 'CLOSED' ? { closedAt: new Date() } : {}) },
      });
      await this.audit.record(tx, {
        actorUserId, action: 'PRIVACY_INCIDENT_RECORDED', targetType: 'PrivacyIncident',
        targetId: created.id, targetLabel: reference, afterData: { reference, seriousRisk: created.seriousRisk, status: created.status },
      });
      return this.present(created);
    });
  }

  async update(id: string, input: PrivacyIncidentInput, actorUserId: string) {
    const data = this.normalize(input, false);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.privacyIncident.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Incident introuvable');
      const closing = data.status === 'CLOSED' && current.status !== 'CLOSED';
      const reopening = data.status === 'OPEN' && current.status === 'CLOSED';
      const updated = await tx.privacyIncident.update({
        where: { id },
        data: { ...(data as any), updatedById: actorUserId,
          ...(closing ? { closedAt: new Date() } : {}), ...(reopening ? { closedAt: null } : {}) },
      });
      await this.audit.record(tx, {
        actorUserId, action: 'PRIVACY_INCIDENT_UPDATED', targetType: 'PrivacyIncident',
        targetId: id, targetLabel: current.reference,
        beforeData: { seriousRisk: current.seriousRisk, status: current.status },
        afterData: { seriousRisk: updated.seriousRisk, status: updated.status, fields: Object.keys(data) },
      });
      return this.present(updated);
    });
  }

  /** Export du registre (CSV, séparateur « ; », UTF-8 avec BOM) à remettre à la Commission sur demande. */
  async exportCsv() {
    const rows = await this.prisma.privacyIncident.findMany({ orderBy: { discoveredAt: 'asc' } });
    const header = ['Référence', 'Prise de connaissance', 'Début', 'Fin', 'Date inconnue', 'Circonstances', 'Renseignements visés',
      'Raison si inconnus', 'Personnes concernées', 'Approximation', 'Risque de préjudice sérieux', 'Évaluation du risque',
      'Avis à la Commission', 'Avis aux personnes', 'Avis public', 'Raison de l’avis public', 'Mesures prises', 'Statut', 'Fermé le',
      'Conserver jusqu’au'];
    const d = (v: Date | null) => (v ? v.toISOString().slice(0, 10) : '');
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const risk: Record<string, string> = { UNDETERMINED: 'À évaluer', NO: 'Non', YES: 'Oui' };
    const lines = rows.map((r) => [r.reference, d(r.discoveredAt), d(r.occurredFrom), d(r.occurredTo), r.occurredDateUnknown ? 'Oui' : 'Non',
      r.circumstances, r.informationConcerned, r.informationUnknownReason, r.personsAffected, r.personsAffectedEstimated ? 'Oui' : 'Non',
      risk[r.seriousRisk] || r.seriousRisk, r.riskAssessment, d(r.caiNotifiedAt), d(r.personsNotifiedAt), d(r.publicNoticeAt),
      r.publicNoticeReason, r.measures, r.status === 'CLOSED' ? 'Fermé' : 'Ouvert', d(r.closedAt), d(retentionUntil(r.discoveredAt))]
      .map(esc).join(';'));
    return '﻿' + [header.map(esc).join(';'), ...lines].join('\r\n');
  }
}
