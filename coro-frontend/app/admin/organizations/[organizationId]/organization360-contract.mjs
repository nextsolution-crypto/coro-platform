export const ORGANIZATION_360_TABS = Object.freeze([
  ['overview', 'Vue d’ensemble'], ['users', 'Utilisateurs'], ['clients', 'Clients'], ['sites', 'Bâtiments'],
  ['capabilities', 'Fonctions et droits'], ['commercial', 'Commercial'], ['usage', 'Utilisation'],
  ['measurement', 'Mesure de l’usage'],
  ['security', 'Sécurité'], ['audit-events', 'Journal d’audit'],
]);

export const renderTabListForContract = () =>
  ORGANIZATION_360_TABS.map(([code, label]) => `<button data-tab="${code}">${label}</button>`).join('');
