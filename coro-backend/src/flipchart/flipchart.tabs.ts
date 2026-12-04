/**
 * Onglets du flipchart du coordonnateur d'urgence (11 × 17, onglets en escalier).
 * Chaque procédure du PMU est rangée sous un onglet selon son code de bibliothèque.
 * Une procédure inconnue (personnalisée) tombe dans « Urgence interne ».
 */
export type FlipchartTabKey =
  | 'fire'
  | 'medical'
  | 'bomb'
  | 'internal'
  | 'threat'
  | 'external'
  | 'evacuation'
  | 'phones'
  | 'checklist';

export interface FlipchartTab {
  key: FlipchartTabKey;
  labelFR: string;
  labelEN: string;
  color: string;
  /** Codes de procédures du PMU rangés sous cet onglet (vide = onglet fixe). */
  codes: string[];
}

export const FLIPCHART_TABS: FlipchartTab[] = [
  { key: 'fire', labelFR: 'Incendie', labelEN: 'Fire', color: '#D62828', codes: ['P003', 'P004', 'P101', 'P102', 'P021', 'P026', 'P028', 'P002'] },
  { key: 'medical', labelFR: 'Urgence médicale', labelEN: 'Medical emergency', color: '#1B8FD2', codes: ['P013', 'P106', 'P027'] },
  { key: 'bomb', labelFR: 'Alerte à la bombe', labelEN: 'Bomb threat', color: '#5A4FA6', codes: ['P019', 'P015'] },
  {
    key: 'internal',
    labelFR: 'Urgence interne',
    labelEN: 'Internal emergency',
    color: '#E8A317',
    codes: ['P005', 'P103', 'P104', 'P105', 'P014', 'P018', 'P107', 'P012', 'P016', 'P017', 'P108', 'P029', 'P030', 'P031', 'P032'],
  },
  { key: 'threat', labelFR: 'Menace active', labelEN: 'Active threat', color: '#1F1F1F', codes: ['P011'] },
  { key: 'external', labelFR: 'Urgence externe', labelEN: 'External emergency', color: '#7A5523', codes: ['P020', 'P022', 'P023', 'P024', 'P025'] },
  { key: 'evacuation', labelFR: 'Évacuation', labelEN: 'Evacuation', color: '#EE7D22', codes: [] },
  { key: 'phones', labelFR: 'Numéros d’urgence', labelEN: 'Emergency numbers', color: '#7D8790', codes: [] },
  { key: 'checklist', labelFR: 'Checklist menace téléphonique', labelEN: 'Phone threat checklist', color: '#A89584', codes: [] },
];

/** Procédures sans rôle de coordonnateur (occupants, directives générales) : jamais dans le flipchart. */
export const EXCLUDED_CODES = new Set(['P001']);

export function tabForProcedure(code: string | undefined): FlipchartTabKey {
  if (code) {
    for (const tab of FLIPCHART_TABS) if (tab.codes.includes(code)) return tab.key;
  }
  return 'internal';
}

export function tabLabel(tab: FlipchartTab, lang: 'fr' | 'en') {
  return lang === 'fr' ? tab.labelFR : tab.labelEN;
}
