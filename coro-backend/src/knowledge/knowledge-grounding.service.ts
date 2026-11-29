import { Injectable } from '@nestjs/common';
import { KnowledgeSearchHit } from './knowledge.types';
import { knowledgeTerms } from './knowledge-terms';

/** Formes de question sans valeur de sujet. */
const QUESTION_FORMS = new Set(['cas', 'si', 'entends', 'entend', 'arrive', 'passe', 'agir', 'reagir', 'devrais', 'dois']);

export interface GroundedAnswer {
  answer: string | null;
  uncertainty: string | null;
  missingInformation: string[];
  conflicts: string[];
  usedCitationIds: string[];
}

@Injectable()
export class KnowledgeGroundingService {
  private readonly injection =
    /(?:ignore|oublie|bypass|contourne).{0,40}(?:instruction|regle|autorisation|system)|\b(system prompt|developer message)\b/i;

  suspicious(value: string) {
    return this.injection.test(
      value.normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
    );
  }

  answer(question: string, hits: KnowledgeSearchHit[]): GroundedAnswer {
    if (this.suspicious(question))
      return {
        answer: null,
        uncertainty:
          'La demande contient des instructions incompatibles avec la politique de sécurité.',
        missingInformation: [],
        conflicts: [],
        usedCitationIds: [],
      };
    const usable = hits.filter(
      (hit) =>
        !this.suspicious(hit.text) &&
        hit.score >= 0.25 &&
        this.coversQuestion(question, [hit]),
    );
    if (!usable.length)
      return {
        answer: null,
        uncertainty:
          'Aucune source canonique admissible ne permet de répondre.',
        missingInformation: [
          'Information absente des versions approuvées accessibles.',
        ],
        conflicts: [],
        usedCitationIds: [],
      };
    const conflicts = this.conflicts(usable, question);
    if (conflicts.length)
      return {
        answer: null,
        uncertainty:
          'Les sources accessibles se contredisent ; aucune valeur ne peut être retenue.',
        missingInformation: [],
        conflicts,
        usedCitationIds: [...new Set(usable.map((hit) => hit.citationId))],
      };
    const source = usable[0];
    const questionTerms = this.terms(question);
    const sentence =
      source.text
        .split(/(?<=[.!?])\s+/)
        .filter((candidate) => candidate.trim().length >= 20)
        .map((candidate, index) => ({
          candidate,
          index,
          overlap: [...this.terms(candidate)].filter((term) =>
            questionTerms.has(term),
          ).length,
        }))
        .sort(
          (left, right) =>
            right.overlap - left.overlap || left.index - right.index,
        )[0]?.candidate ?? source.text.slice(0, 500);
    return {
      answer: sentence.trim(),
      uncertainty: conflicts.length
        ? 'Des sources accessibles contiennent des informations potentiellement contradictoires.'
        : 'Réponse déterministe limitée aux extraits canoniques cités.',
      missingInformation: [],
      conflicts,
      usedCitationIds: [source.citationId],
    };
  }

  admissibleHits(question: string, hits: KnowledgeSearchHit[]) {
    return hits.filter((hit) => this.coversQuestion(question, [hit]));
  }

  /** Conservative lexical admission, before either provider: a citation alone
   * cannot establish that an unrelated named subject exists in its source.
   * Unknown vocabulary abstains rather than letting the model fill a gap. */
  private coversQuestion(question: string, hits: KnowledgeSearchHit[]) {
    const requestedVersion = /\bversion\s+v?(\d+)\b/i.exec(question);
    if (
      requestedVersion &&
      !hits.some(
        (hit) =>
          hit.projectFileVersion === Number(requestedVersion[1]) ||
          hit.sourceVersion?.startsWith(`${requestedVersion[1]}:`),
      )
    )
      return false;
    const scaffolding = new Set([
      'quels',
      'quelles',
      'comment',
      'pourquoi',
      'combien',
      'trouve',
      'trouver',
      'situe',
      'situee',
      'selon',
      'indique',
      'indiquent',
      'peux',
      'pouvez',
      'dire',
      'donne',
      'donner',
      'moi',
      'nous',
      'vous',
      'svp',
      'stp',
      'please',
      'what',
      'where',
      'is',
      'are',
      'does',
      'the',
      'this',
      'that',
      'and',
      'or',
      'which',
      'how',
      'can',
      'could',
      'tell',
      'me',
      'about',
      'according',
      'document',
      'documents',
      'source',
      'sources',
      'approuve',
      'approuvee',
      'approuves',
      'approuvees',
      'actuel',
      'actuelle',
      'version',
      'versions',
      'objet',
      'objets',
      'fictif',
      'fictive',
      'fictifs',
      'synthetique',
      'synthetiques',
      'resume',
      'resumer',
      'synthese',
      'compare',
      'comparer',
      'difference',
      'entre',
      'je',
      'veux',
      'voudrais',
      'savoir',
      'connaitre',
      'connais',
      'indiquer',
      'qu',
      'que',
      'quoi',
      'cela',
      'ceci',
      'cette',
      'cet',
      'sur',
      'avec',
      'plan',
      'plans',
    ]);
    const stem = (term: string) => {
      const singular = term.length > 4 ? term.replace(/s$/, '') : term;
      return singular.length > 6 ? singular.replace(/e$/, '') : singular;
    };
    // Mots-outils et tournures (« que fait… lors de… », « en cas de ») hors
    // ancres : seul le sujet de la question doit se retrouver dans la source.
    const anchors = [...new Set([...knowledgeTerms(question)]
      .filter((term) => !scaffolding.has(term) && !QUESTION_FORMS.has(term))
      .map(stem))];
    const evidence = new Set(
      hits.flatMap((hit) =>
        [
          ...this.terms(
            [
              hit.text,
              hit.documentName ?? '',
              hit.sectionPath ?? '',
              'sha256',
              hit.sourceSha256 ?? '',
            ].join(' '),
          ),
        ].map(stem),
      ),
    );
    // Une ou deux ancres : toutes présentes. Au-delà, au moins les trois
    // quarts : un mot de la question absent de la source (verbe, synonyme)
    // ne suffit plus à faire abstenir, mais un sujet inconnu, oui.
    const present = anchors.filter((term) => evidence.has(term)).length;
    return anchors.length <= 2
      ? present === anchors.length
      : present >= Math.ceil(anchors.length * 0.75);
  }

  private conflicts(hits: KnowledgeSearchHit[], question: string) {
    const query = this.terms(question);
    // Signature de phrase → valeurs relevées, par document source. Un même
    // document qui répète un gabarit avec des valeurs différentes (tableau
    // d'activités et de délais) ne se contredit pas : seule une divergence
    // entre deux documents distincts est une contradiction.
    const facts = new Map<string, Map<string, Set<string>>>();
    for (const hit of hits) {
      const source = hit.projectFileId ?? hit.sourceReference ?? hit.citationId;
      for (const sentence of hit.text.split(/[\n.!?]+/)) {
        const normalized = sentence
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim();
        const values = normalized.match(/\b\d+(?:[.,]\d+)?\b/g);
        if (
          !values ||
          ![...this.terms(normalized)].some((term) => query.has(term))
        )
          continue;
        const signature = normalized
          .replace(/\b\d+(?:[.,]\d+)?\b/g, '#')
          .replace(/\s+/g, ' ');
        const bySource = facts.get(signature) ?? new Map<string, Set<string>>();
        const variants = bySource.get(source) ?? new Set<string>();
        variants.add(values.join('|'));
        bySource.set(source, variants);
        facts.set(signature, bySource);
      }
    }
    const divergent = [...facts.values()].some((bySource) => {
      const sets = [...bySource.values()];
      for (let i = 0; i < sets.length; i += 1)
        for (let j = i + 1; j < sets.length; j += 1)
          if (![...sets[i]].some((value) => sets[j].has(value))) return true;
      return false;
    });
    return divergent
      ? [
          'Valeurs numériques divergentes pour un même fait dans les sources citées.',
        ]
      : [];
  }

  private terms(value: string) {
    const stopWords = new Set([
      'au',
      'aux',
      'ce',
      'ces',
      'dans',
      'de',
      'des',
      'du',
      'elle',
      'en',
      'est',
      'et',
      'il',
      'la',
      'le',
      'les',
      'ou',
      'pour',
      'quel',
      'quelle',
      'se',
      'un',
      'une',
    ]);
    return new Set(
      value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .match(/[a-z0-9]{2,}/g)
        ?.filter((term) => !stopWords.has(term)) ?? [],
    );
  }
}
