import { knowledgePhrases, knowledgeTerms, phraseScore } from './knowledge-terms';

describe('knowledge-terms', () => {
  it('ignore la tournure de la question', () => {
    expect([...knowledgeTerms('Que doit faire le responsable d’étage lors d’une évacuation ?')]).toEqual([
      'responsable',
      'etage',
      'evacuation',
    ]);
  });

  it('reconnaît les expressions exactes', () => {
    const question = knowledgePhrases('Où est le point de rassemblement ?');
    expect([...question]).toEqual(['point rassemblement']);
    expect(phraseScore(question, 'Le point de rassemblement est le stationnement est.')).toBe(1);
    expect(phraseScore(question, 'Point de contrôle. Rassemblement des équipes.')).toBe(0);
  });
});
