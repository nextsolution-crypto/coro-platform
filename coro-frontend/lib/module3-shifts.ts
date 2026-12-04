/* Copie de coro-backend/src/generator/module3-shifts.ts — garder identique. */
/**
 * Quarts de travail de l'équipe d'urgence (liste des membres, section 3.2).
 * Une seule règle pour l'éditeur, le générateur et le PDF : les quarts du
 * configurateur (Description générale → Occupation des lieux) ; à défaut, les
 * anciens indicateurs jour / soir / nuit. Copie identique côté interface :
 * coro-frontend/lib/module3-shifts.ts.
 */
export interface ShiftDef {
  id: string;
  label: string;
  label_en: string;
  hasWeekend?: boolean;
}

const LEGACY: Record<string, { fr: string; en: string }> = {
  jour: { fr: 'Jour', en: 'Day' },
  soir: { fr: 'Soir', en: 'Evening' },
  nuit: { fr: 'Nuit', en: 'Night' },
  general: { fr: 'Général', en: 'General' },
};

/** Identifiant stable d'un quart (règle historique de l'éditeur, à ne pas changer). */
export function shiftId(name: string): string {
  return String(name ?? '').trim().toLowerCase().replace(/\s+/g, '_');
}

export function shiftDefs(
  quartsOccupation: Array<{ nomQuart?: string; occupantsSamedi?: unknown; occupantsDimanche?: unknown }> | undefined,
  legacyShifts: string[] = ['jour'],
): ShiftDef[] {
  const seen = new Set<string>();
  const fromConfig = (quartsOccupation ?? [])
    .filter((q) => q && String(q.nomQuart ?? '').trim())
    .map((q) => {
      const label = String(q.nomQuart).trim();
      return { id: shiftId(label), label, label_en: label, hasWeekend: !!(q.occupantsSamedi || q.occupantsDimanche) };
    })
    .filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)));
  if (fromConfig.length) return fromConfig;
  const legacy = (legacyShifts.length ? legacyShifts : ['jour']).filter((s) => !seen.has(s) && (seen.add(s), true));
  return legacy.map((id) => ({ id, label: LEGACY[id]?.fr ?? prettify(id), label_en: LEGACY[id]?.en ?? prettify(id) }));
}

function prettify(id: string): string {
  const text = String(id ?? '').replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

/** Libellé d'un quart pour l'affichage et le PDF (jamais l'identifiant brut). */
export function shiftLabel(
  member: { shift?: string; shiftLabel?: string; shiftLabel_en?: string },
  lang: 'fr' | 'en',
): string {
  const stored = lang === 'en' ? member.shiftLabel_en || member.shiftLabel : member.shiftLabel;
  if (stored) return stored;
  const id = member.shift ?? '';
  return LEGACY[id] ? LEGACY[id][lang] : prettify(id);
}

export interface AlignableMember {
  id: string;
  roleId: string;
  roleLabel: string;
  roleLabel_en: string;
  shift: string;
  shiftLabel?: string;
  shiftLabel_en?: string;
  schedule: 'semaine' | 'weekend';
  personneDesignee: string;
  substitut: string;
}

/**
 * Aligne la liste des membres sur les rôles actifs et les quarts en vigueur,
 * sans jamais perdre un nom : une ligne d'un ancien quart (ex. « jour » avant
 * la saisie des quarts au configurateur) est reportée sur un quart actuel du
 * même rôle et du même horaire. Les rôles inactifs disparaissent de la liste ;
 * les rôles ajoutés directement dans la liste des membres sont gardés.
 */
/** Rôle créé dans l'organigramme (custom_xxx), pas dans le tableau 3.2 (custom_role_xxx). */
function isDeletedChartRole(roleId: string): boolean {
  return roleId.startsWith('custom_') && !roleId.startsWith('custom_role_');
}

export function alignMembers<M extends AlignableMember>(
  members: M[],
  roles: Array<{ id: string; label: string; label_en: string; isActive?: boolean }>,
  defs: ShiftDef[],
): AlignableMember[] {
  const known = new Set(roles.map((r) => r.id));
  // Rôles ajoutés directement dans la liste des membres (absents de l'organigramme) : gardés.
  // Un rôle personnalisé supprimé de l'organigramme (custom_xxx) ne survit pas dans le tableau.
  const tableOnly = members
    .filter((m) => !known.has(m.roleId) && !isDeletedChartRole(m.roleId))
    .filter((m, i, all) => all.findIndex((x) => x.roleId === m.roleId) === i)
    .map((m) => ({ id: m.roleId, label: m.roleLabel, label_en: m.roleLabel_en, isActive: true }));
  const active = [...roles, ...tableOnly].filter((r) => r.isActive !== false && r.id !== 'sys_agent_liaison');
  const ids = new Set(defs.map((d) => d.id));
  const out: AlignableMember[] = [];
  for (const role of active) {
    for (const schedule of ['semaine', 'weekend'] as const) {
      const mine = members.filter((m) => m.roleId === role.id && m.schedule === schedule);
      const orphans = mine
        .filter((m) => !ids.has(m.shift) && (m.personneDesignee || m.substitut))
        .concat(mine.filter((m) => !ids.has(m.shift) && !(m.personneDesignee || m.substitut)));
      for (const def of defs) {
        const exact = mine.find((m) => m.shift === def.id);
        const reused = exact ?? (orphans.length ? orphans.shift() : undefined);
        out.push({
          ...(reused ?? {}),
          id: reused?.id ?? `${role.id}_${schedule}_${def.id}`,
          roleId: role.id,
          roleLabel: role.label,
          roleLabel_en: role.label_en,
          shift: def.id,
          shiftLabel: def.label,
          shiftLabel_en: def.label_en,
          schedule,
          personneDesignee: reused?.personneDesignee ?? '',
          substitut: reused?.substitut ?? '',
        });
      }
    }
  }
  return out;
}
