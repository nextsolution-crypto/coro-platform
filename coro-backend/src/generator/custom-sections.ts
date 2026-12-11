// ============================================================
// Sections personnalisées des documents (PMU, PSI, PCA)
//
// Une section personnalisée est rédigée par le conseiller dans l'éditeur
// visuel et insérée n'importe où dans le document. Elle vit dans
// Document.content.customSections : elle suit donc le verrou de version,
// l'historique, l'approbation (empreinte du contenu) et la duplication.
//
// Ancrage : un module (numéro d'origine, stable même si l'ordre des modules
// change) et la section du PDF qu'elle suit (identifiant de sous-section du
// rendu, ou une autre section personnalisée ; null = début du module).
// Une ancre disparue (section retirée par une régénération) renvoie la
// section en fin de module : rien n'est jamais perdu.
// ============================================================

import { randomUUID } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { sanitizeDocumentString } from './document-content-security';

export type CustomSectionEnStatus = 'MISSING' | 'TO_REVIEW' | 'REVIEWED';

export interface CustomSection {
  id: string;
  module: number;
  after: string | null;
  titleFr: string;
  titleEn: string;
  htmlFr: string;
  htmlEn: string;
  enStatus: CustomSectionEnStatus;
  createdAt: string;
  createdBy: string | null;
  updatedAt: string;
  updatedBy: string | null;
  origin?: { type: 'TEMPLATE' | 'COPY'; id: string } | null;
}

export const CUSTOM_ID_PREFIX = 'cs_';
export const MAX_CUSTOM_SECTIONS = 200;
export const MAX_TITLE_LENGTH = 200;
export const MAX_HTML_LENGTH = 300_000;

export function isCustomSectionId(id: unknown): id is string {
  return typeof id === 'string' && /^cs_[A-Za-z0-9-]{8,64}$/.test(id);
}

export function newCustomSectionId() {
  return `${CUSTOM_ID_PREFIX}${randomUUID()}`;
}

export function customSectionsOf(content: any): CustomSection[] {
  const list = content?.customSections;
  return Array.isArray(list)
    ? list.filter((s: any) => s && isCustomSectionId(s.id) && Number.isInteger(s.module))
    : [];
}

function cleanTitle(value: unknown, field: string, required: boolean): string {
  if (value === undefined || value === null) {
    if (required) throw new BadRequestException(`${field} est requis`);
    return '';
  }
  if (typeof value !== 'string') throw new BadRequestException(`${field} invalide`);
  // Un titre est du texte : aucune balise.
  const text = sanitizeDocumentString(value)
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (required && !text) throw new BadRequestException(`${field} est requis`);
  if (text.length > MAX_TITLE_LENGTH)
    throw new BadRequestException(`${field} : ${MAX_TITLE_LENGTH} caractères au plus`);
  return text;
}

function cleanHtml(value: unknown, field: string): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new BadRequestException(`${field} invalide`);
  if (value.length > MAX_HTML_LENGTH)
    throw new BadRequestException(`${field} trop long`);
  const html = sanitizeDocumentString(value).trim();
  // Un éditeur vide renvoie « <p></p> » : on le traite comme vide.
  return /^(<p>(\s|<br\s*\/?>)*<\/p>\s*)*$/i.test(html) ? '' : html;
}

export function hasText(html: string): boolean {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0;
}

export interface CustomSectionInput {
  titleFr?: unknown;
  titleEn?: unknown;
  htmlFr?: unknown;
  htmlEn?: unknown;
  enStatus?: unknown;
}

/** Applique une saisie à une section (création ou modification). */
export function applyCustomSectionInput(
  base: Partial<CustomSection>,
  input: CustomSectionInput,
  actorId: string | null,
  now = new Date(),
): CustomSection {
  const titleFr =
    input.titleFr !== undefined ? cleanTitle(input.titleFr, 'Le titre', true) : base.titleFr ?? '';
  if (!titleFr) throw new BadRequestException('Le titre est requis');
  const titleEn =
    input.titleEn !== undefined ? cleanTitle(input.titleEn, 'Le titre anglais', false) : base.titleEn ?? '';
  const htmlFr = input.htmlFr !== undefined ? cleanHtml(input.htmlFr, 'Le contenu') : base.htmlFr ?? '';
  const htmlEn = input.htmlEn !== undefined ? cleanHtml(input.htmlEn, 'Le contenu anglais') : base.htmlEn ?? '';

  // La version anglaise : absente, proposée (à relire) ou relue.
  let enStatus: CustomSectionEnStatus = base.enStatus ?? 'MISSING';
  if (input.enStatus !== undefined) {
    if (!['MISSING', 'TO_REVIEW', 'REVIEWED'].includes(String(input.enStatus)))
      throw new BadRequestException('Statut de la version anglaise invalide');
    enStatus = input.enStatus as CustomSectionEnStatus;
  }
  if (!titleEn && !hasText(htmlEn)) enStatus = 'MISSING';
  else if (enStatus === 'MISSING') enStatus = 'TO_REVIEW';
  // Le français a changé après une relecture : l'anglais est à revoir.
  const frChanged =
    (input.titleFr !== undefined && titleFr !== base.titleFr) ||
    (input.htmlFr !== undefined && htmlFr !== base.htmlFr);
  if (frChanged && enStatus === 'REVIEWED' && input.enStatus === undefined) enStatus = 'TO_REVIEW';

  const stamp = now.toISOString();
  return {
    id: base.id ?? newCustomSectionId(),
    module: base.module as number,
    after: base.after ?? null,
    titleFr,
    titleEn,
    htmlFr,
    htmlEn,
    enStatus,
    createdAt: base.createdAt ?? stamp,
    createdBy: base.createdBy ?? actorId,
    updatedAt: stamp,
    updatedBy: actorId,
    origin: base.origin ?? null,
  };
}

export function validateAnchor(module: unknown, after: unknown, modules: number[]) {
  const moduleNumber = Number(module);
  if (!Number.isInteger(moduleNumber) || !modules.includes(moduleNumber))
    throw new BadRequestException('Module invalide');
  if (after !== null && after !== undefined && (typeof after !== 'string' || after.length > 200))
    throw new BadRequestException('Position invalide');
  return { module: moduleNumber, after: (after as string | null | undefined) ?? null };
}

// ── Placement ────────────────────────────────────────────────

export type PlacedItem<T> =
  | { kind: 'base'; id: string; item: T }
  | { kind: 'custom'; section: CustomSection };

/**
 * Ordonne les sections d'un module : sections du rendu dans leur ordre, et
 * chaque section personnalisée juste après son ancre (dans l'ordre de la
 * liste quand plusieurs suivent la même ancre). Ancre inconnue : fin du module.
 */
export function placeInModule<T>(
  baseItems: Array<{ id: string | null; item: T }>,
  customs: CustomSection[],
): Array<PlacedItem<T> | { kind: 'unanchored'; item: T }> {
  const known = new Set<string>();
  for (const b of baseItems) if (b.id) known.add(b.id);
  for (const c of customs) known.add(c.id);

  const children = new Map<string | null, CustomSection[]>();
  const orphans: CustomSection[] = [];
  for (const c of customs) {
    const anchor = c.after && known.has(c.after) && c.after !== c.id ? c.after : c.after === null ? null : undefined;
    if (anchor === undefined) {
      orphans.push(c);
      continue;
    }
    const list = children.get(anchor) ?? [];
    list.push(c);
    children.set(anchor, list);
  }

  const out: Array<PlacedItem<T> | { kind: 'unanchored'; item: T }> = [];
  const placed = new Set<string>();
  const emitChildren = (anchor: string | null, depth = 0) => {
    if (depth > MAX_CUSTOM_SECTIONS) return;
    for (const c of children.get(anchor) ?? []) {
      if (placed.has(c.id)) continue;
      placed.add(c.id);
      out.push({ kind: 'custom', section: c });
      emitChildren(c.id, depth + 1);
    }
  };

  emitChildren(null);
  for (const b of baseItems) {
    if (b.id) {
      out.push({ kind: 'base', id: b.id, item: b.item });
      emitChildren(b.id);
    } else {
      out.push({ kind: 'unanchored', item: b.item });
    }
  }
  // Ancres disparues, ou cycles : en fin de module, dans l'ordre de la liste.
  for (const c of [...orphans, ...customs]) {
    if (placed.has(c.id)) continue;
    placed.add(c.id);
    out.push({ kind: 'custom', section: c });
    emitChildren(c.id);
  }
  return out;
}

// ── Numérotation ─────────────────────────────────────────────

/** « 3.4 — Titre » → { major: 3, minor: 4 } ; null si la section n'est pas numérotée. */
export function parseSectionNumber(title: string | undefined, seq: number) {
  const m = /^\s*(\d+)\.(\d+)(?![\d])/.exec(title ?? '');
  if (!m || Number(m[1]) !== seq) return null;
  return { major: Number(m[1]), minor: Number(m[2]) };
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Applique une transformation au texte visible d'un HTML seulement : jamais
 * aux balises, attributs, ni au contenu des blocs <style> et <script>
 * (une hauteur de ligne « 1.8 » n'est pas un numéro de section).
 */
export function mapHtmlText(html: string, fn: (text: string) => string): string {
  return html
    .split(/(<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]*>)/i)
    .map((part) => (part.startsWith('<') ? part : fn(part)))
    .join('');
}

/**
 * Remplace un numéro de section (et ses sous-numéros 3.4.1…) dans du HTML,
 * seulement en texte (jamais dans une balise ou un attribut).
 */
export function renumberHtml(html: string, from: string, to: string): string {
  if (from === to) return html;
  const pattern = new RegExp(`(^|[^\\d.])${escapeRegExp(from)}(?=$|[^\\d]|\\.\\d)`, 'g');
  return mapHtmlText(html, (text) => text.replace(pattern, `$1${to}`));
}

/**
 * Renvois « voir section 3.4 », « sections 3.4 », « see section 3.4 »… mis à
 * jour selon la nouvelle numérotation. Les nombres isolés (3.4 m, 3.4 kg) ne
 * sont jamais touchés.
 */
export function updateCrossReferences(html: string, mapping: Map<string, string>): string {
  if (!mapping.size) return html;
  const pattern =
    /(\b(?:sections?|voir(?:\s+(?:la\s+)?section)?|see(?:\s+section)?|cf\.(?:\s+section)?)\s+)(\d+\.\d+)(?!\d)/gi;
  return mapHtmlText(html, (text) =>
    text.replace(pattern, (all, lead: string, num: string) =>
      mapping.has(num) ? `${lead}${mapping.get(num)}` : all,
    ),
  );
}
