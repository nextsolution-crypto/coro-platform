import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { consolidationDate, mergeLanguages, MergedSubstance, parseScheduleOne } from './rue-schedule-parser';

// Liste officielle des substances de l'annexe 1 du RUE (2019), chargée depuis
// les fichiers XML de Justice Canada (anglais et français). Le fondateur voit
// un aperçu (nombre, différences, échantillon) avant d'appliquer ; la liste
// est versionnée par la date de consolidation du règlement.

export const OFFICIAL_SOURCES = {
  en: 'https://laws-lois.justice.gc.ca/eng/XML/SOR-2019-51.xml',
  fr: 'https://laws-lois.justice.gc.ca/fra/XML/DORS-2019-51.xml',
};
export const REGULATORY_SOURCE = 'DORS/2019-51, annexe 1 (Justice Canada)';

type Preview = {
  fingerprint: string;
  version: string | null;
  total: number;
  byPart: Record<string, number>;
  added: number;
  changed: number;
  removed: number;
  sample: { part: number; item: number; cas: string; nameFR: string; nameEN: string; concentrationPercent: number; minimumQuantityTonnes: number; hazardCategory: string }[];
  changes: { part: number; item: number; cas: string; nameFR: string; what: string }[];
};

@Injectable()
export class RueReferenceService {
  private readonly logger = new Logger(RueReferenceService.name);

  constructor(private readonly prisma: PrismaService) {}

  private async download(url: string): Promise<string> {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { Accept: 'application/xml' } });
    if (!response.ok) throw new BadRequestException(`Justice Canada a répondu ${response.status}`);
    const text = await response.text();
    if (text.length > 5_000_000) throw new BadRequestException('Fichier officiel inattendu (trop volumineux)');
    return text;
  }

  async loadOfficial(): Promise<{ substances: MergedSubstance[]; version: string | null; fingerprint: string }> {
    const [en, fr] = await Promise.all([this.download(OFFICIAL_SOURCES.en), this.download(OFFICIAL_SOURCES.fr)]);
    let substances: MergedSubstance[];
    try {
      substances = mergeLanguages(parseScheduleOne(en), parseScheduleOne(fr));
    } catch (error) {
      throw new BadRequestException(`Lecture de l'annexe 1 impossible : ${error instanceof Error ? error.message : error}`);
    }
    const version = consolidationDate(en);
    const fingerprint = createHash('sha256').update(JSON.stringify({ version, substances })).digest('hex');
    return { substances, version, fingerprint };
  }

  private async diff(substances: MergedSubstance[]) {
    const existing = await this.prisma.rueRegulatedSubstance.findMany({
      select: {
        schedulePart: true,
        scheduleItem: true,
        casNumber: true,
        nameFR: true,
        nameEN: true,
        minimumConcentrationPercent: true,
        minimumQuantityTonnes: true,
        hazardCategory: true,
        isActive: true,
      },
    });
    const byKey = new Map(existing.map((row: any) => [`${row.schedulePart}:${row.scheduleItem}`, row]));
    const changes: Preview['changes'] = [];
    let added = 0;
    let changed = 0;
    for (const s of substances) {
      const current: any = byKey.get(`${s.part}:${s.item}`);
      if (!current) {
        added++;
        continue;
      }
      const what: string[] = [];
      if (current.casNumber !== s.cas) what.push(`CAS ${current.casNumber} → ${s.cas}`);
      if (current.nameFR !== s.nameFR) what.push(`nom « ${current.nameFR} » → « ${s.nameFR} »`);
      if (Number(current.minimumConcentrationPercent) !== s.concentrationPercent) what.push(`concentration ${current.minimumConcentrationPercent} → ${s.concentrationPercent} %`);
      if (Number(current.minimumQuantityTonnes) !== s.minimumQuantityTonnes) what.push(`seuil ${current.minimumQuantityTonnes} → ${s.minimumQuantityTonnes} t`);
      if (current.hazardCategory !== s.hazardCategory) what.push(`catégorie ${current.hazardCategory} → ${s.hazardCategory}`);
      if (!current.isActive) what.push('réactivée');
      if (what.length) {
        changed++;
        changes.push({ part: s.part, item: s.item, cas: s.cas, nameFR: s.nameFR, what: what.join(' ; ') });
      }
    }
    const official = new Set(substances.map((s) => `${s.part}:${s.item}`));
    const removed = existing.filter((row: any) => row.isActive && !official.has(`${row.schedulePart}:${row.scheduleItem}`)).length;
    return { added, changed, removed, changes: changes.slice(0, 50) };
  }

  async preview(): Promise<Preview> {
    const { substances, version, fingerprint } = await this.loadOfficial();
    const byPart: Record<string, number> = {};
    for (const s of substances) byPart[`Partie ${s.part}`] = (byPart[`Partie ${s.part}`] ?? 0) + 1;
    // Échantillon fixe et réparti, pour la vérification par le fondateur.
    const step = Math.max(1, Math.floor(substances.length / 12));
    const sample = substances
      .filter((_s, index) => index % step === 0)
      .slice(0, 12)
      .map((s) => ({
        part: s.part,
        item: s.item,
        cas: s.cas,
        nameFR: s.nameFR,
        nameEN: s.nameEN,
        concentrationPercent: s.concentrationPercent,
        minimumQuantityTonnes: s.minimumQuantityTonnes,
        hazardCategory: s.hazardCategory,
      }));
    return { fingerprint, version, total: substances.length, byPart, sample, ...(await this.diff(substances)) };
  }

  /**
   * Applique la liste officielle. Le fichier est retéléchargé : il doit être
   * identique à l'aperçu vérifié (empreinte), sinon rien n'est appliqué.
   * Une substance retirée du règlement est désactivée, jamais supprimée
   * (les sites qui la déclaraient gardent leur historique).
   */
  async apply(expectedFingerprint: string) {
    if (typeof expectedFingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(expectedFingerprint)) {
      throw new BadRequestException('Aperçu manquant : affichez l’aperçu avant d’appliquer.');
    }
    const { substances, version, fingerprint } = await this.loadOfficial();
    if (fingerprint !== expectedFingerprint) {
      throw new ConflictException('La liste officielle a changé depuis l’aperçu : affichez un nouvel aperçu.');
    }
    const regulatoryVersion = version ? `Consolidé au ${version}` : null;
    await this.prisma.$transaction(async (tx: any) => {
      for (const s of substances) {
        const data = {
          casNumber: s.cas,
          nameFR: s.nameFR,
          nameEN: s.nameEN,
          minimumConcentrationPercent: s.concentrationPercent,
          minimumQuantityTonnes: s.minimumQuantityTonnes,
          hazardCategory: s.hazardCategory,
          isActive: true,
          regulatorySource: REGULATORY_SOURCE,
          regulatoryVersion,
          source: 'GOVERNMENT_REFERENCE' as const,
        };
        await tx.rueRegulatedSubstance.upsert({
          where: { schedulePart_scheduleItem: { schedulePart: s.part, scheduleItem: s.item } },
          create: { schedulePart: s.part, scheduleItem: s.item, ...data },
          update: data,
        });
      }
      await tx.rueRegulatedSubstance.updateMany({
        where: {
          isActive: true,
          NOT: { OR: substances.map((s) => ({ schedulePart: s.part, scheduleItem: s.item })) },
        },
        data: { isActive: false },
      });
    }, { timeout: 60_000 });
    this.logger.log(`[RUE] Annexe 1 appliquée : ${substances.length} substances (${regulatoryVersion ?? 'version inconnue'}).`);
    return { applied: substances.length, version };
  }

  async status() {
    const [total, active, latest] = await Promise.all([
      this.prisma.rueRegulatedSubstance.count(),
      this.prisma.rueRegulatedSubstance.count({ where: { isActive: true, source: 'GOVERNMENT_REFERENCE' } }),
      this.prisma.rueRegulatedSubstance.findFirst({
        where: { regulatorySource: REGULATORY_SOURCE },
        orderBy: { updatedAt: 'desc' },
        select: { regulatoryVersion: true, updatedAt: true },
      }),
    ]);
    return { total, active, version: latest?.regulatoryVersion ?? null, appliedAt: latest?.updatedAt ?? null };
  }
}
