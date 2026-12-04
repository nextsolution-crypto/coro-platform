// ============================================================
// CORO — Générateur HTML Module 3 : Organigramme + Membres
// Reproduit fidèlement la structure top/full/left-right de l'éditeur
// ============================================================

import { escapeHtml } from '../cover.template';
import { shiftLabel } from '../../../generator/module3-shifts';

/** Couleur d'une case : code hexadécimal seulement (aucun CSS arbitraire dans le PDF). */
export function safeColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9A-Fa-f]{3,8}$/.test(value.trim()) ? value.trim() : fallback;
}

export function renderModule3(
  sections: any[],
  lang: 'fr' | 'en',
  moduleSeqNumber: number = 3,
  options: { showHeader?: boolean } = {},
): { html31: string; html32: string; has32: boolean } {
  const isFr = lang === 'fr';
  const s31 = sections.find((s: any) => s.id === '3.1');
  const s32 = sections.find((s: any) => s.id === '3.2');

  const sectionHeader = (id: string, title: string) => {
    const subNum = id.split('.')[1];
    const displayId = `${moduleSeqNumber}.${subNum}`;
    return `
      <div class="section-header">
        <span class="section-id">${displayId}</span>
        <span class="section-title-line2">${escapeHtml(title)}</span>
        <div class="section-bar"></div>
      </div>
    `;
  };

  // ── 3.1 — Organigramme : modèle des PMU Word ──
  // Le coordonnateur d'urgence en haut ; une ligne centrale descend et chaque rôle
  // y est relié : équipe interne du bâtiment à gauche, locataires à droite. L'agent
  // de liaison (et tout rôle « pleine largeur ») se place sous le coordonnateur,
  // au-dessus des colonnes, sans être relié à la ligne.
  const allRoles = (s31?.orgRoles || []).filter((r: any) => r.isActive);
  const sortByOrder = (a: any, b: any) => (a.order ?? 0) - (b.order ?? 0);
  const group = (r: any) =>
    r.column === 'top' ? 'top' : r.column === 'full' || r.id === 'sys_agent_liaison' ? 'band' : r.column === 'right' ? 'right' : 'left';
  const topRoles = allRoles.filter((r: any) => group(r) === 'top').sort(sortByOrder);
  const bandRoles = allRoles.filter((r: any) => group(r) === 'band').sort(sortByOrder);
  const leftRoles = allRoles.filter((r: any) => group(r) === 'left').sort(sortByOrder);
  const rightRoles = allRoles.filter((r: any) => group(r) === 'right').sort(sortByOrder);

  const LINE = '#404040';
  const renderBox = (role: any) => {
    const label = isFr ? role.label : role.label_en;
    const note = isFr ? role.note : role.note_en;
    const borderColor = role.borderColor ? safeColor(role.borderColor, '') : '';
    const bg = safeColor(role.color, '#2C3E50');
    const border = borderColor
      ? `1.5px solid ${borderColor}`
      : bg.toUpperCase() === '#FFFFFF' ? '1px solid #8497B0' : `1px solid ${bg}`;
    return `<div style="background-color:${bg};color:${safeColor(role.textColor, '#FFFFFF')};border:${border};min-height:15mm;padding:6px 10px;font-size:9.5pt;font-weight:700;text-transform:uppercase;text-align:center;display:flex;flex-direction:column;justify-content:center;align-items:center;box-sizing:border-box;">${escapeHtml(label)}${note ? `<div style="font-size:8.5pt;font-weight:400;text-transform:none;margin-top:1px;">${escapeHtml(note)}</div>` : ''}</div>`;
  };
  const header = (text: string) =>
    `<div style="background-color:${LINE};color:#FFFFFF;font-size:9pt;text-align:center;padding:4px 0;">${text}</div>`;
  /** Une rangée : case gauche, colonne de la ligne centrale, case droite. */
  const row = (left: string, right: string, o: { tieLeft?: boolean; tieRight?: boolean; last?: boolean; spine?: boolean }) => `
    <div style="display:flex;align-items:stretch;break-inside:avoid;page-break-inside:avoid;">
      <div style="flex:1;padding:5px 0;">${left}</div>
      <div style="width:12mm;position:relative;flex-shrink:0;">
        ${o.spine === false ? '' : `<div style="position:absolute;left:50%;margin-left:-1px;top:0;${o.last ? 'height:50%;' : 'bottom:0;'}border-left:2px solid ${LINE};"></div>`}
        ${o.tieLeft ? `<div style="position:absolute;left:0;width:50%;top:50%;border-top:2px solid ${LINE};"></div>` : ''}
        ${o.tieRight ? `<div style="position:absolute;left:50%;right:0;top:50%;border-top:2px solid ${LINE};"></div>` : ''}
      </div>
      <div style="flex:1;padding:5px 0;">${right}</div>
    </div>`;

  const hasTeam = leftRoles.length > 0 || rightRoles.length > 0;
  const twoColumns = rightRoles.length > 0;
  const lines: string[] = [];
  for (const role of bandRoles) lines.push(row(renderBox(role), '', { spine: hasTeam }));
  if (hasTeam)
    lines.push(
      row(
        header(isFr ? 'Responsabilité du gestionnaire' : 'Management responsibility'),
        twoColumns ? header(isFr ? 'Responsabilité du locataire' : 'Tenant responsibility') : '',
        {},
      ),
    );
  const count = Math.max(leftRoles.length, rightRoles.length);
  for (let i = 0; i < count; i++) {
    const l = leftRoles[i];
    const r = rightRoles[i];
    lines.push(row(l ? renderBox(l) : '', r ? renderBox(r) : '', { tieLeft: !!l, tieRight: !!r, last: i === count - 1 }));
  }

  const topHtml = topRoles.map(renderBox).join('<div style="height:4px"></div>');
  const html31 = `
    <div>
      ${options.showHeader === false ? '' : sectionHeader('3.1', s31?.title || (isFr ? 'ORGANIGRAMME' : 'ORGANIZATIONAL CHART'))}
      <div style="padding:4px 0;">
        ${topHtml}
        ${lines.join('')}
      </div>
    </div>
  `;

  // ── 3.2 — Tableau des membres ──
  const members = s32?.members || [];

  // N'affiche les lignes "Fin de semaine" que si au moins une contient une vraie donnée
  const hasWeekendData = members.some((m: any) =>
    m.schedule === 'weekend' && (m.personneDesignee || m.substitut)
  );
  const visibleMembers = hasWeekendData
    ? members
    : members.filter((m: any) => m.schedule !== 'weekend');


  const scheduleLabel: Record<string, string> = isFr
    ? { semaine: 'Semaine', weekend: 'Fin de semaine' }
    : { semaine: 'Weekday', weekend: 'Weekend' };

  const memberRows = visibleMembers.map((m: any) => `
    <tr>
      <td style="font-weight:600;">${escapeHtml(isFr ? m.roleLabel : m.roleLabel_en)}</td>
      <td>${scheduleLabel[m.schedule] || m.schedule}</td>
      <td>${escapeHtml(shiftLabel(m, lang))}</td>
      <td>${escapeHtml(m.personneDesignee || '—')}</td>
      <td>${escapeHtml(m.substitut || '—')}</td>
    </tr>
  `).join('');

  const html32 = `
    <div class="page-break">
      ${sectionHeader('3.2', s32?.title || (isFr ? 'LISTE DES MEMBRES' : 'MEMBER LIST'))}
      <table>
        <thead>
          <tr>
            <th>${isFr ? 'Rôle' : 'Role'}</th>
            <th>${isFr ? 'Horaire' : 'Schedule'}</th>
            <th>${isFr ? 'Quart' : 'Shift'}</th>
            <th>${isFr ? 'Personne désignée' : 'Designated person'}</th>
            <th>${isFr ? 'Substitut' : 'Substitute'}</th>
          </tr>
        </thead>
        <tbody>${memberRows}</tbody>
      </table>
    </div>
  `;

  return { html31, html32, has32: !!s32 };
}