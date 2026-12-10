import { str } from './rue-configuration.fields';

// Messages prévalidés par scénario (envoi rapide, déc. 2026).
//
// Pendant la mise en service, le client rédige et fait approuver, pour chaque
// scénario, le message d'alerte et le message de fin d'alerte. Pendant
// l'urgence, l'alerte part alors en une seule confirmation (30 à 45 s) : le
// texte a déjà été relu et approuvé à froid.
//
// Règles :
// - toute modification des messages, de la consigne ou de la mesure de
//   protection du scénario retire l'approbation (texte à relire) ;
// - un message modifié pendant l'urgence ne part jamais en envoi rapide :
//   il repasse par le parcours détaillé.

export const MESSAGE_FIELDS = [
  'alertTitleFR',
  'alertMessageFR',
  'alertTitleEN',
  'alertMessageEN',
  'allClearTitleFR',
  'allClearMessageFR',
  'allClearTitleEN',
  'allClearMessageEN',
] as const;

/** Champs du scénario dont la modification retire l'approbation des messages. */
export const MESSAGE_DEPENDENT_SCENARIO_FIELDS = ['publicInstructionFR', 'publicInstructionEN', 'defaultProtectiveAction'];

export const MESSAGES_UNAPPROVED = {
  messagesApprovedAt: null,
  messagesApprovedByType: null,
  messagesApprovedById: null,
};

type Out = Record<string, string | null | undefined>;

export function messageFields(b: any): Out {
  const out: Out = {
    alertTitleFR: str(b?.alertTitleFR, 120, 'Titre de l’alerte (FR)'),
    alertMessageFR: str(b?.alertMessageFR, 600, 'Message d’alerte (FR)'),
    alertTitleEN: str(b?.alertTitleEN, 120, 'Alert title (EN)'),
    alertMessageEN: str(b?.alertMessageEN, 600, 'Alert message (EN)'),
    allClearTitleFR: str(b?.allClearTitleFR, 120, 'Titre de fin d’alerte (FR)'),
    allClearMessageFR: str(b?.allClearMessageFR, 600, 'Message de fin d’alerte (FR)'),
    allClearTitleEN: str(b?.allClearTitleEN, 120, 'All clear title (EN)'),
    allClearMessageEN: str(b?.allClearMessageEN, 600, 'All clear message (EN)'),
  };
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out;
}

type ScenarioMessages = {
  alertTitleFR?: string | null;
  alertMessageFR?: string | null;
  allClearTitleFR?: string | null;
  allClearMessageFR?: string | null;
  publicInstructionFR?: string | null;
  messagesApprovedAt?: Date | null;
};

const filled = (v: unknown) => typeof v === 'string' && v.trim().length > 0;

/** Ce qui manque aux messages d'un scénario, en clair. */
export function messagesMissing(s: ScenarioMessages): string[] {
  const missing: string[] = [];
  if (!filled(s.alertTitleFR) || !filled(s.alertMessageFR)) missing.push('le message d’alerte (titre et texte en français)');
  if (!filled(s.publicInstructionFR)) missing.push('la consigne au public');
  if (!filled(s.allClearTitleFR) || !filled(s.allClearMessageFR)) missing.push('le message de fin d’alerte (titre et texte en français)');
  return missing;
}

export function messagesReady(s: ScenarioMessages) {
  return messagesMissing(s).length === 0 && Boolean(s.messagesApprovedAt);
}

/** Titre envoyé : en mode test, la mention TEST est toujours ajoutée. */
export function sendTitle(title: string, sandbox: boolean, lang: 'FR' | 'EN') {
  const prefix = lang === 'FR' ? 'TEST – ' : 'TEST – ';
  const clean = title.trim();
  return sandbox && !/^test\b/i.test(clean) ? `${prefix}${clean}` : clean;
}

/** Texte envoyé : en mode test, une phrase rappelle qu'aucune action n'est requise. */
export function sendMessage(message: string, sandbox: boolean, lang: 'FR' | 'EN') {
  const clean = message.trim();
  if (!sandbox) return clean;
  return lang === 'FR'
    ? `CECI EST UN TEST. Aucune action n’est requise. ${clean}`
    : `THIS IS A TEST. No action is required. ${clean}`;
}
