import { Injectable } from '@nestjs/common';
import { CapabilityCode } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EntitlementResolver } from './entitlement-resolver.service';
import { capabilityEnforcementMode } from './family-entitlement';

/**
 * M8-07 — Fonctions actives par client, comparées à ce que promet le site.
 *
 * Chaque offre vendable est rattachée à ses codes de droits d'accès et à sa
 * page publique (ou à son absence). Le rapport dit, pour chaque client et
 * chaque bâtiment, ce qui est réellement actif, et signale les écarts :
 * une offre promise sur le site sans aucun client actif, ou une fonction
 * active chez un client sans page publique qui la décrive.
 */
export interface CoverageOffer {
  key: string;
  label: string;
  codes: CapabilityCode[];
  /** Page publique de getcoro.io qui présente l'offre, ou null. */
  siteRoute: string | null;
  /** Variables techniques qui doivent être actives sur le serveur. */
  technicalFlags?: string[];
  /**
   * Inclus d'office (aucun droit d'accès requis) : présent pour toutes les
   * organisations dès que le serveur l'active. Jamais un écart « non vendu ».
   */
  includedIn?: string;
}

export interface CoverageBuilding {
  id: string;
  name: string;
  offers: Record<string, boolean>;
}
export interface CoverageClient extends CoverageBuilding {
  buildings: CoverageBuilding[];
}

export const COVERAGE_OFFERS: CoverageOffer[] = [
  { key: 'SENTINELLE', label: 'CORO Sentinelle (présence, évacuation)', codes: ['SENTINELLE'], siteRoute: '/sentinelle' },
  { key: 'SENTINELLE_POPULATION', label: 'Sentinelle Population', codes: ['SENTINELLE_POPULATION'], siteRoute: '/sentinelle-population' },
  // Socle : inclus pour tous (docs/CORO_PERIMETRE_MODULES.md).
  { key: 'INCIDENT', label: 'CORO Incident (urgences)', codes: ['INCIDENT', 'SENTINELLE'], siteRoute: '/coro-incident', includedIn: 'Portail client' },
  {
    key: 'SECURITY_WORKSTATION',
    label: 'Poste de sécurité (CORO Report, main courante)',
    codes: ['SECURITY_WORKSTATION', 'INCIDENT_REPORTS'],
    // Présenté dans la section « CORO Report » de la page Sentinelle.
    siteRoute: '/sentinelle',
    technicalFlags: ['INCIDENT_REPORTS_ENABLED', 'OPERATIONAL_LOG_ENABLED'],
    includedIn: 'Portail client (avec CORO Report)',
  },
  { key: 'KNOWLEDGE', label: 'CORO Knowledge', codes: ['KNOWLEDGE'], siteRoute: '/coro-knowledge', includedIn: 'Portail client' },
  { key: 'AI', label: 'CORO AI', codes: ['AI'], siteRoute: '/coro-ai', includedIn: 'Portail client et application conseiller' },
  { key: 'NETWORK', label: 'CORO Network (multi-sites)', codes: ['NETWORK'], siteRoute: null },
  { key: 'DISPLAY', label: 'CORO Display (plans sur écrans)', codes: ['DISPLAY'], siteRoute: null },
  { key: 'PERFORMANCE', label: 'Performance (mandats, heures, capacité)', codes: ['PERFORMANCE'], siteRoute: '/performance-objectifs', includedIn: 'Socle CORO Professional (application conseiller)' },
];

type Resolution = Awaited<ReturnType<EntitlementResolver['resolve']>>;
const technicallyOn = (offer: CoverageOffer) =>
  (offer.technicalFlags ?? []).every((flag) => process.env[flag] === 'true');
const effective = (resolution: Resolution | null) =>
  Boolean(
    resolution?.availability.isAvailable &&
      resolution.licensed &&
      resolution.enabled &&
      resolution.effectiveState === 'EFFECTIVE',
  );

@Injectable()
export class CapabilityCoverageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: EntitlementResolver,
  ) {}

  private async active(
    organizationId: string,
    code: CapabilityCode,
    scope: { clientId?: string; buildingId?: string },
  ): Promise<boolean> {
    try {
      return effective(await this.resolver.resolve({ organizationId, capabilityCode: code, ...scope }));
    } catch {
      // Code absent du catalogue commercial : jamais actif.
      return false;
    }
  }

  /**
   * Vue d'ensemble de toutes les organisations actives : ce qui est actif
   * dans chacune (droit d'organisation, de client ou de bâtiment) et les
   * écarts avec le site calculés sur l'ensemble de la plateforme.
   */
  async summary(now = new Date()) {
    const organizations = await this.prisma.organization.findMany({
      where: { isActive: true },
      select: { id: true, name: true, isInternal: true },
      orderBy: { name: 'asc' },
    });
    const scoped = await this.prisma.capabilityEntitlement.findMany({
      where: { organization: { isActive: true }, scope: { not: 'ORGANIZATION' } },
      select: {
        organizationId: true,
        source: true,
        capability: { select: { code: true } },
        revisions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          select: { lifecycle: true, enabled: true, effectiveFrom: true, effectiveUntil: true },
        },
      },
    });
    const live = (r?: { lifecycle: string; enabled: boolean; effectiveFrom: Date; effectiveUntil: Date | null }) =>
      Boolean(r && r.lifecycle === 'GRANTED' && r.enabled && r.effectiveFrom <= now && (!r.effectiveUntil || r.effectiveUntil > now));
    const rows: Array<{ id: string; name: string; isInternal: boolean; offers: Record<string, boolean>; partial: boolean }> = [];
    for (const org of organizations) {
      const scopedCodes = new Set(
        scoped.filter((e) => e.organizationId === org.id && live(e.revisions[0])).map((e) => e.capability.code),
      );
      const offers: Record<string, boolean> = {};
      for (const offer of COVERAGE_OFFERS)
        offers[offer.key] = offer.includedIn
          ? technicallyOn(offer)
          : offer.codes.some((code) => scopedCodes.has(code)) ||
          (await Promise.all(offer.codes.map((code) => this.active(org.id, code, {})))).some(Boolean);
      rows.push({ id: org.id, name: org.name, isInternal: org.isInternal, offers, partial: scopedCodes.size > 0 });
    }
    const technical = Object.fromEntries(
      COVERAGE_OFFERS.map((offer) => [offer.key, (offer.technicalFlags ?? []).every((flag) => process.env[flag] === 'true')]),
    );
    const activeAnywhere = (key: string) => rows.some((row) => !row.isInternal && row.offers[key]);
    const gaps = COVERAGE_OFFERS.flatMap((offer) => {
      const found: Array<{ offer: string; kind: string; message: string }> = [];
      if (offer.includedIn) {
        if (!technicallyOn(offer))
          found.push({ offer: offer.key, kind: 'INCLUDED_NOT_DEPLOYED', message: `Inclus d’office (${offer.includedIn}), mais désactivé techniquement sur le serveur.` });
        return found;
      }
      if (offer.siteRoute && !activeAnywhere(offer.key))
        found.push({ offer: offer.key, kind: 'PROMISED_NOT_ACTIVE', message: `La page ${offer.siteRoute} existe, mais aucune organisation cliente n’a encore ce module ouvert (ni contrat, ni essai).` });
      if (!offer.siteRoute && activeAnywhere(offer.key))
        found.push({ offer: offer.key, kind: 'ACTIVE_NOT_ON_SITE', message: 'Actif chez au moins une organisation cliente mais présenté sur aucune page du site.' });
      if (offer.technicalFlags?.length && activeAnywhere(offer.key) && !technical[offer.key])
        found.push({ offer: offer.key, kind: 'LICENSED_NOT_DEPLOYED', message: 'Vendu à un client, mais désactivé techniquement sur le serveur.' });
      return found;
    });
    return {
      generatedAt: now.toISOString(),
      enforcementMode: capabilityEnforcementMode(),
      offers: COVERAGE_OFFERS.map(({ key, label, siteRoute, includedIn }) => ({ key, label, siteRoute, includedIn: includedIn ?? null, technicallyEnabled: technical[key] })),
      organizations: rows,
      gaps,
    };
  }

  options(organizationId: string, now = new Date()) {
    return optionsMatrix(this.prisma, organizationId, now);
  }

  async coverage(organizationId: string) {
    const clients = await this.prisma.client.findMany({
      where: { organizationId, isActive: true },
      select: {
        id: true,
        name: true,
        buildings: {
          where: { isActive: true },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    });
    const organizationLevel: Record<string, boolean> = {};
    for (const offer of COVERAGE_OFFERS)
      organizationLevel[offer.key] = offer.includedIn
        ? technicallyOn(offer)
        : (await Promise.all(offer.codes.map((code) => this.active(organizationId, code, {})))).some(Boolean);

    const rows: CoverageClient[] = [];
    for (const client of clients) {
      const clientLevel: Record<string, boolean> = {};
      for (const offer of COVERAGE_OFFERS)
        clientLevel[offer.key] =
          organizationLevel[offer.key] ||
          (await Promise.all(offer.codes.map((code) => this.active(organizationId, code, { clientId: client.id })))).some(Boolean);
      const buildings: CoverageBuilding[] = [];
      for (const building of client.buildings) {
        const offers: Record<string, boolean> = {};
        for (const offer of COVERAGE_OFFERS)
          offers[offer.key] =
            clientLevel[offer.key] ||
            (
              await Promise.all(
                offer.codes.map((code) =>
                  this.active(organizationId, code, { clientId: client.id, buildingId: building.id }),
                ),
              )
            ).some(Boolean);
        buildings.push({ id: building.id, name: building.name, offers });
      }
      rows.push({ id: client.id, name: client.name, offers: clientLevel, buildings });
    }

    const technical = Object.fromEntries(
      COVERAGE_OFFERS.map((offer) => [
        offer.key,
        (offer.technicalFlags ?? []).every((flag) => process.env[flag] === 'true'),
      ]),
    );
    const activeAnywhere = (key: string) =>
      rows.some((client) => client.offers[key] || client.buildings.some((building) => building.offers[key]));
    const gaps = COVERAGE_OFFERS.flatMap((offer) => {
      const found: Array<{ offer: string; kind: string; message: string }> = [];
      if (offer.includedIn) {
        if (!technicallyOn(offer))
          found.push({
            offer: offer.key,
            kind: 'INCLUDED_NOT_DEPLOYED',
            message: `Inclus d’office (${offer.includedIn}), mais désactivé techniquement sur le serveur.`,
          });
        return found;
      }
      if (offer.siteRoute && !activeAnywhere(offer.key))
        found.push({
          offer: offer.key,
          kind: 'PROMISED_NOT_ACTIVE',
          message: `La page ${offer.siteRoute} existe, mais aucun client n’a encore ce module ouvert (ni contrat, ni essai).`,
        });
      if (!offer.siteRoute && activeAnywhere(offer.key))
        found.push({
          offer: offer.key,
          kind: 'ACTIVE_NOT_ON_SITE',
          message: 'Actif chez au moins un client mais présenté sur aucune page du site.',
        });
      if (offer.technicalFlags?.length && activeAnywhere(offer.key) && !technical[offer.key])
        found.push({
          offer: offer.key,
          kind: 'LICENSED_NOT_DEPLOYED',
          message: 'Vendu à un client, mais désactivé techniquement sur le serveur.',
        });
      return found;
    });

    return {
      generatedAt: new Date().toISOString(),
      enforcementMode: capabilityEnforcementMode(),
      offers: COVERAGE_OFFERS.map(({ key, label, siteRoute, includedIn }) => ({
        key,
        label,
        siteRoute,
        includedIn: includedIn ?? null,
        technicallyEnabled: technical[key],
      })),
      clients: rows,
      gaps,
    };
  }
}

/** Options vendues à part, pilotées par interrupteurs (docs/CORO_PERIMETRE_MODULES.md). */
export const SWITCHABLE_OPTIONS = [
  { code: 'SENTINELLE', label: 'CORO Sentinelle', priceNote: 'Prix par site, par mois' },
  { code: 'SENTINELLE_POPULATION', label: 'Sentinelle Population', priceNote: 'Sur devis' },
  { code: 'NETWORK', label: 'CORO Network', priceNote: 'Sur devis' },
  { code: 'DISPLAY', label: 'CORO Display', priceNote: 'Sur devis' },
] as const;

type GrantRow = {
  id: string;
  scope: string;
  clientId: string | null;
  buildingId: string | null;
  source: string;
  lockVersion: number;
  capability: { code: string };
  sourceContract: { id: string; reference: string; title: string; status: string } | null;
  sourceContractRevision: {
    revisionNumber: number;
    status: string;
    termEndAt: Date | null;
    effectiveUntil: Date | null;
    renewalMode: string;
    renewalNoticeDays: number | null;
  } | null;
  revisions: Array<{
    id: string;
    lifecycle: string;
    enabled: boolean;
    effectiveFrom: Date;
    effectiveUntil: Date | null;
    reason: string;
  }>;
};

/** État courant d'un droit : actif maintenant, à venir, échu, désactivé, suspendu ou révoqué. */
export function grantState(
  revision: GrantRow['revisions'][number] | undefined,
  now: Date,
): 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'DISABLED' | 'SUSPENDED' | 'REVOKED' | 'UNKNOWN' {
  if (!revision) return 'UNKNOWN';
  if (revision.lifecycle === 'REVOKED') return 'REVOKED';
  if (revision.lifecycle === 'SUSPENDED') return 'SUSPENDED';
  if (!revision.enabled) return 'DISABLED';
  if (revision.effectiveFrom > now) return 'SCHEDULED';
  if (revision.effectiveUntil && revision.effectiveUntil <= now) return 'EXPIRED';
  return 'ACTIVE';
}

export async function optionsMatrix(prisma: PrismaService, organizationId: string, now = new Date()) {
  const [organization, clients, grants, policies] = await Promise.all([
    prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true, commercialRelationship: true } }),
    prisma.client.findMany({
      where: { organizationId, isActive: true },
      select: {
        id: true,
        name: true,
        buildings: { where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.capabilityEntitlement.findMany({
      where: { organizationId, capability: { code: { in: SWITCHABLE_OPTIONS.map((o) => o.code) } } },
      select: {
        id: true,
        scope: true,
        clientId: true,
        buildingId: true,
        source: true,
        lockVersion: true,
        capability: { select: { code: true } },
        sourceContract: { select: { id: true, reference: true, title: true, status: true } },
        sourceContractRevision: {
          select: { revisionNumber: true, status: true, termEndAt: true, effectiveUntil: true, renewalMode: true, renewalNoticeDays: true },
        },
        revisions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          select: { id: true, lifecycle: true, enabled: true, effectiveFrom: true, effectiveUntil: true, reason: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    }) as Promise<GrantRow[]>,
    prisma.capabilityScopePolicy.findMany({
      where: { status: 'ALLOWED', capability: { code: { in: SWITCHABLE_OPTIONS.map((o) => o.code) } } },
      select: { scope: true, capability: { select: { code: true, isAvailable: true } } },
    }),
  ]);
  return {
    asOf: now.toISOString(),
    enforcementMode: capabilityEnforcementMode(),
    organization,
    options: SWITCHABLE_OPTIONS.map((option) => ({
      ...option,
      allowedScopes: policies.filter((p) => p.capability.code === option.code && p.capability.isAvailable).map((p) => p.scope),
    })),
    clients,
    grants: grants
      .map((g) => {
        const revision = g.revisions[0];
        return {
          id: g.id,
          code: g.capability.code,
          scope: g.scope,
          clientId: g.clientId,
          buildingId: g.buildingId,
          source: g.source,
          lockVersion: g.lockVersion,
          revisionId: revision?.id ?? null,
          state: grantState(revision, now),
          effectiveFrom: revision?.effectiveFrom.toISOString() ?? null,
          effectiveUntil: revision?.effectiveUntil?.toISOString() ?? null,
          reason: revision?.reason ?? null,
          contract: g.sourceContract
            ? {
                ...g.sourceContract,
                revisionNumber: g.sourceContractRevision?.revisionNumber ?? null,
                termEndAt: (g.sourceContractRevision?.termEndAt ?? g.sourceContractRevision?.effectiveUntil)?.toISOString() ?? null,
                renewalMode: g.sourceContractRevision?.renewalMode ?? null,
                renewalNoticeDays: g.sourceContractRevision?.renewalNoticeDays ?? null,
              }
            : null,
        };
      })
      .filter((g) => g.state !== 'REVOKED'),
  };
}
