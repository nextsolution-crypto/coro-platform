import { ExtractedPage } from './knowledge.types';

/**
 * Le registre de formation d'un PMU/PSI (section « Registre de formation »)
 * contient des noms et des résultats de participants : données personnelles
 * recueillies pour le suivi de formation, pas pour la recherche documentaire.
 * Quand un plan exporté est versé dans CORO Knowledge, cette section est
 * remplacée par une mention avant le découpage et l'indexation.
 */
const REGISTER_TITLE = /^(?:\d+\.\d+\s*(?:[—–-]\s*)?)?(?:REGISTRE DE FORMATION|TRAINING REGISTER)$/i;
const NUMBERED_HEADING = /^\d+\.\d+(?:\s|$)/;
export const TRAINING_REGISTER_PLACEHOLDER =
  '[Registre de formation retiré de CORO Knowledge : données personnelles des participants.]';

export function redactTrainingRegister(pages: ExtractedPage[]): ExtractedPage[] {
  let inRegister = false;
  return pages.map((page) => {
    const lines = page.text.replace(/\r\n?/g, '\n').split('\n');
    const kept: string[] = [];
    let changed = false;
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index].trim();
      const next = (lines[index + 1] ?? '').trim();
      // Titre sur une ligne (« 7.1 REGISTRE DE FORMATION ») ou numéro seul suivi du titre.
      const startsHere = REGISTER_TITLE.test(line) || (/^\d+\.\d+$/.test(line) && REGISTER_TITLE.test(next));
      if (startsHere) {
        if (!inRegister) kept.push(line, TRAINING_REGISTER_PLACEHOLDER);
        inRegister = true;
        changed = true;
        if (!REGISTER_TITLE.test(line)) index += 1;
        continue;
      }
      if (inRegister && NUMBERED_HEADING.test(line)) inRegister = false;
      if (inRegister) {
        changed = true;
        continue;
      }
      kept.push(lines[index]);
    }
    return changed ? { ...page, text: kept.join('\n') } : page;
  });
}
