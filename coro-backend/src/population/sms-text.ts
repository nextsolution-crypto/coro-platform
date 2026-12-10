// Texte SMS d'urgence (déc. 2026).
//
// Le débit des opérateurs se compte en SEGMENTS. Un SMS en alphabet GSM
// (7 bits) tient 160 caractères par segment (153 si plusieurs) ; un seul
// caractère hors de cet alphabet (apostrophe typographique ’, ê, ô, ç…)
// fait passer tout le message en UCS-2 : 70 caractères par segment (67 si
// plusieurs). Une alerte de 300 caractères passait ainsi de 2 à 5
// segments, donc 2,5 fois plus lente à livrer à toute la population.
//
// On garde les accents de l'alphabet GSM (é, è, à, ù…) et on remplace les
// autres par leur lettre de base : le message reste lisible en français.
// Contenu : titre + consigne (ce que la personne doit faire), le texte
// détaillé restant dans le courriel.

// Alphabet GSM 03.38 de base (sans l'extension).
const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
// Extension (compte pour 2 caractères).
const GSM_EXTENDED = '^{}\\[~]|€';

const REPLACEMENTS: Array<[RegExp, string]> = [
  [/[’‘‚‛′`´]/g, "'"],
  [/[“”„‟«»″]/g, '"'],
  [/[–—―‒]/g, '-'],
  [/…/g, '...'],
  [/[  -​  ]/g, ' '],
  [/[âãá]/g, 'a'],
  [/[ÂÃÁÀ]/g, 'A'],
  [/[êë]/g, 'e'],
  [/[ÊËÈ]/g, 'E'],
  [/[îïí]/g, 'i'],
  [/[ÎÏÍÌ]/g, 'I'],
  [/[ôõó]/g, 'o'],
  [/[ÔÕÓÒ]/g, 'O'],
  [/[ûú]/g, 'u'],
  [/[ÛÚÙ]/g, 'U'],
  [/ç/g, 'c'],
  [/ÿ/g, 'y'],
  [/œ/g, 'oe'],
  [/Œ/g, 'OE'],
  [/°/g, ' deg'],
];

/** Convertit en alphabet GSM (caractères inconnus retirés). */
export function toGsm7(text: string): string {
  let out = String(text ?? '');
  for (const [pattern, replacement] of REPLACEMENTS) out = out.replace(pattern, replacement);
  out = [...out]
    .map((ch) => (GSM_BASIC.includes(ch) || GSM_EXTENDED.includes(ch) ? ch : ''))
    .join('');
  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

export function isGsm7(text: string) {
  return [...text].every((ch) => GSM_BASIC.includes(ch) || GSM_EXTENDED.includes(ch));
}

/** Longueur facturée (extension = 2) en GSM, ou nombre de caractères en UCS-2. */
export function smsLength(text: string) {
  return isGsm7(text) ? [...text].reduce((n, ch) => n + (GSM_EXTENDED.includes(ch) ? 2 : 1), 0) : [...text].length;
}

export function smsSegments(text: string) {
  const length = smsLength(text);
  if (isGsm7(text)) return length <= 160 ? 1 : Math.ceil(length / 153);
  return length <= 70 ? 1 : Math.ceil(length / 67);
}

/**
 * SMS d'alerte : « Titre. Consigne » (ou le message s'il n'y a pas de
 * consigne), en alphabet GSM. Le texte complet reste dans le courriel.
 */
export function composeAlertSms(parts: { title?: string | null; instruction?: string | null; message?: string | null }) {
  const title = (parts.title ?? '').trim().replace(/[.:\s]+$/, '');
  const body = (parts.instruction ?? '').trim() || (parts.message ?? '').trim();
  const text = [title, body].filter(Boolean).join('. ');
  return toGsm7(text);
}
