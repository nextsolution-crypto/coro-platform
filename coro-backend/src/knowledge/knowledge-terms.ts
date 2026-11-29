/**
 * Mots significatifs d'une question ou d'un extrait (sans accents, minuscules),
 * hors mots-outils et formulations de question (« que doit faire… »), pour
 * que le classement porte sur le sujet et non sur la tournure.
 */
const STOP_WORDS = new Set([
  'a', 'au', 'aux', 'avec', 'ce', 'ces', 'cet', 'cette', 'comment', 'dans', 'de', 'des', 'doit',
  'doivent', 'du', 'elle', 'en', 'est', 'et', 'etre', 'faire', 'faut', 'il', 'ils', 'je', 'la',
  'le', 'les', 'leur', 'leurs', 'lors', 'ma', 'mes', 'mon', 'ne', 'nos', 'notre', 'nous', 'on',
  'ou', 'par', 'pas', 'peut', 'pour', 'qu', 'quand', 'que', 'quel', 'quelle', 'quelles', 'quels',
  'qui', 'quoi', 'sa', 'se', 'ses', 'signifie', 'son', 'sont', 'sur', 'un', 'une', 'vos', 'votre',
  'y', 'the', 'of', 'and', 'what', 'is',
]);

export function knowledgeWords(text: string): string[] {
  return (
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .match(/[a-z0-9]+/g)
      ?.filter((word) => word.length >= 2 && !STOP_WORDS.has(word)) ?? []
  );
}

export function knowledgeTerms(text: string): Set<string> {
  return new Set(knowledgeWords(text));
}

/** Paires de mots consécutifs (« code orange », « point rassemblement »). */
export function knowledgePhrases(text: string): Set<string> {
  const words = knowledgeWords(text);
  const pairs = new Set<string>();
  for (let index = 1; index < words.length; index += 1) pairs.add(`${words[index - 1]} ${words[index]}`);
  return pairs;
}

/** Part des paires de la question présentes telles quelles dans l'extrait. */
export function phraseScore(question: Set<string>, text: string): number {
  if (!question.size) return 0;
  const present = knowledgePhrases(text);
  return [...question].filter((pair) => present.has(pair)).length / question.size;
}
