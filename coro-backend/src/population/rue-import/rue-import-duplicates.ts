import type { ProposalItem, RueProposal } from './rue-import-extraction';

// Détection des doublons entre une proposition d'import et ce que le site a
// déjà (autre import, saisie manuelle, plan CORO). Un PUE et son rapport de
// dispersion décrivent souvent les mêmes scénarios : sans cela, le client les
// créerait deux fois.

export type SiteSnapshot = {
  assessmentStatus: string | null;
  substances: { id: string; cas: string; name: string; containers: { name: string; code: string | null }[] }[];
  scenarios: {
    id: string;
    name: string;
    impactDistanceKm: number | null;
    zones: { code: string; name: string; maxDistanceKm: number | null }[];
    measures: { title: string }[];
  }[];
  assets: { name: string }[];
  authorities: { name: string; phone: string | null }[];
};

export type DuplicateInfo = { existing: string };

/** Minuscules, sans accents ni ponctuation, espaces réduits. */
export function normalize(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');

/** Même distance à 1 % près (au moins 10 m d'écart toléré). */
export function sameDistance(a: unknown, b: unknown): boolean {
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x <= 0 || y <= 0) return false;
  return Math.abs(x - y) <= Math.max(0.01, 0.01 * Math.max(x, y));
}

/** Scénario du site correspondant à un scénario proposé (même nom ou même distance d'impact). */
export function matchScenario(item: ProposalItem, site: SiteSnapshot) {
  const name = normalize(item.nameFR);
  return (
    site.scenarios.find((s) => name && normalize(s.name) === name) ??
    site.scenarios.find((s) => sameDistance(s.impactDistanceKm, item.impactDistanceKm))
  );
}

export function findDuplicates(proposal: RueProposal, site: SiteSnapshot): Record<string, DuplicateInfo> {
  const found: Record<string, DuplicateInfo> = {};
  const mark = (item: ProposalItem, existing: string) => {
    found[item.id] = { existing };
  };

  const a = proposal.assessment;
  if (a && site.assessmentStatus && a.assessmentStatus === site.assessmentStatus) mark(a, 'Statut déjà indiqué');

  for (const s of proposal.substances) {
    const match = site.substances.find((x) => (s.casNumber && x.cas === s.casNumber) || normalize(x.name) === normalize(s.name));
    if (match) mark(s, match.name);
  }

  for (const c of proposal.containers) {
    const pool = site.substances
      .filter((x) => !c.substanceCasNumber || x.cas === c.substanceCasNumber)
      .flatMap((x) => x.containers);
    const match = pool.find((x) => normalize(x.name) === normalize(c.name) || (c.code && x.code && normalize(x.code) === normalize(c.code)));
    if (match) mark(c, match.name);
  }

  const scenarioByKey = new Map<string, SiteSnapshot['scenarios'][number]>();
  for (const sc of proposal.scenarios) {
    const match = matchScenario(sc, site);
    if (match) {
      scenarioByKey.set(sc.key as string, match);
      mark(sc, `${match.name}${match.impactDistanceKm ? ` (${match.impactDistanceKm} km)` : ''}`);
    }
  }

  for (const z of proposal.zones) {
    const scenario = scenarioByKey.get(z.scenarioKey as string);
    if (!scenario) continue;
    const match = scenario.zones.find((x) => normalize(x.code) === normalize(z.code) || sameDistance(x.maxDistanceKm, z.maxDistanceKm));
    if (match) mark(z, `${match.code} · ${match.name}`);
  }

  for (const m of proposal.measures) {
    const scenario = scenarioByKey.get(m.scenarioKey as string);
    if (!scenario) continue;
    const match = scenario.measures.find((x) => normalize(x.title) === normalize(m.titleFR));
    if (match) mark(m, match.title);
  }

  for (const as of proposal.assets) {
    const match = site.assets.find((x) => normalize(x.name) === normalize(as.name));
    if (match) mark(as, match.name);
  }

  for (const au of proposal.authorities) {
    const phone = digits(au.publicPhone);
    const match = site.authorities.find(
      (x) => normalize(x.name) === normalize(au.name) || (phone.length >= 7 && digits(x.phone) === phone),
    );
    if (match) mark(au, match.name);
  }

  return found;
}
