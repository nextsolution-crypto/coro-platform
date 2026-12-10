// Envoi rapide Sentinelle Population (déc. 2026) — règles partagées par
// l'écran des messages prévalidés et l'écran d'envoi rapide.
// Elles reprennent exactement celles du serveur
// (coro-backend/src/population/rue-configuration/scenario-messages.ts) :
// l'aperçu montre mot pour mot ce qui part.

import { composeAlertSms, smsLength, smsSegments } from "./smsText.mjs";

const filled = (v) => typeof v === "string" && v.trim().length > 0;

/** Ce qui manque aux messages d'un scénario, en clair. */
export function messagesMissing(s) {
  const missing = [];
  if (!filled(s?.alertTitleFR) || !filled(s?.alertMessageFR))
    missing.push("le message d’alerte (titre et texte en français)");
  if (!filled(s?.publicInstructionFR)) missing.push("la consigne au public");
  if (!filled(s?.allClearTitleFR) || !filled(s?.allClearMessageFR))
    missing.push("le message de fin d’alerte (titre et texte en français)");
  return missing;
}

/** Messages complets et approuvés : l'envoi rapide est possible. */
export function messagesReady(s) {
  return messagesMissing(s).length === 0 && Boolean(s?.messagesApprovedAt);
}

export function sendTitle(title, sandbox) {
  const clean = String(title ?? "").trim();
  return sandbox && !/^test\b/i.test(clean) ? `TEST – ${clean}` : clean;
}

export function sendMessage(message, sandbox, lang = "FR") {
  const clean = String(message ?? "").trim();
  if (!sandbox) return clean;
  return lang === "FR"
    ? `CECI EST UN TEST. Aucune action n’est requise. ${clean}`
    : `THIS IS A TEST. No action is required. ${clean}`;
}

export const TEST_INSTRUCTION_FR = "Aucune action requise : ceci est un exercice.";

/** Ce que reçoit un citoyen, exactement (titre, texte, consigne). */
export function outgoingPreview(scenario, kind, sandbox) {
  if (kind === "ALL_CLEAR") {
    return {
      title: sendTitle(scenario.allClearTitleFR, sandbox),
      message: sendMessage(scenario.allClearMessageFR, sandbox),
      instruction: null,
    };
  }
  return {
    title: sendTitle(scenario.alertTitleFR, sandbox),
    message: sendMessage(scenario.alertMessageFR, sandbox),
    instruction: sandbox ? TEST_INSTRUCTION_FR : scenario.publicInstructionFR,
  };
}

/**
 * Lieu en mots simples, pour un citoyen : l'adresse du site si elle est
 * connue (« au 1500, boul. de Montarville, à Boucherville »), sinon son nom.
 */
export function placePhrase(site = {}) {
  const address = String(site.address ?? "").trim();
  const city = String(site.city ?? "").trim();
  const name = String(site.name ?? "").trim();
  if (address) {
    const where = /^\d/.test(address) ? `au ${address}` : `à l’adresse ${address}`;
    return city ? `${where}, à ${city}` : where;
  }
  return name ? `sur le site « ${name} »` : "sur notre site";
}

function placePhraseEN(site = {}) {
  const address = String(site.address ?? "").trim();
  const city = String(site.city ?? "").trim();
  const name = String(site.name ?? "").trim();
  if (address) return city ? `at ${address}, ${city}` : `at ${address}`;
  return name ? `at the “${name}” site` : "at our site";
}

/** Textes de départ, simples et lisibles par tous (à relire et adapter). */
export function suggestedMessages(site = {}) {
  const where = placePhrase(site);
  const whereEN = placePhraseEN(site);
  return {
    alertTitleFR: `ALERTE – Fuite de produit chimique près de chez vous`,
    alertMessageFR: `Un rejet de produit chimique s’est produit ${where}. Votre secteur est touché. Suivez la consigne ci-dessous jusqu’à la fin de l’alerte.`,
    alertTitleEN: `ALERT – Chemical release near you`,
    alertMessageEN: `A chemical release has occurred ${whereEN}. Your area is affected. Follow the instruction below until the all clear.`,
    allClearTitleFR: `FIN D’ALERTE – Le danger est écarté`,
    allClearMessageFR: `L’alerte pour le rejet survenu ${where} est terminée. Vous pouvez reprendre vos activités et aérer votre logement. Merci de votre collaboration.`,
    allClearTitleEN: `ALL CLEAR – The danger is over`,
    allClearMessageEN: `The alert for the release ${whereEN} is over. You may resume your activities and air out your home. Thank you for your cooperation.`,
  };
}

/** Durée lisible : « 38 s », « 1 min 12 s ». */
export function formatDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const min = Math.floor(total / 60);
  const sec = total % 60;
  return min ? `${min} min ${sec} s` : `${sec} s`;
}

/**
 * SMS réellement envoyé (titre + consigne, alphabet GSM) et son poids pour
 * l'opérateur : 1 segment = livraison la plus rapide.
 */
export function smsPreview(parts) {
  const text = composeAlertSms(parts);
  const segments = smsSegments(text);
  return { text, length: smsLength(text), segments, limit: segments > 1 ? 153 * segments : 160 };
}
