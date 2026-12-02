// Libellés partagés des nouveautés CORO (journal des versions).
export const CHANGELOG_AUDIENCE_LABELS: Record<string, string> = {
  ALL: 'Conseillers et clients',
  ADVISORS: 'Conseillers seulement',
  CLIENTS: 'Clients seulement',
};

export const CHANGELOG_KIND_STYLES: Record<string, { label: string; color: string; bg: string }> = {
  NEW: { label: 'Nouveau', color: '#1E8449', bg: '#EAFAF1' },
  IMPROVED: { label: 'Amélioration', color: '#2471A3', bg: '#EBF5FB' },
  FIXED: { label: 'Correction', color: '#B9770E', bg: '#FEF9E7' },
};
