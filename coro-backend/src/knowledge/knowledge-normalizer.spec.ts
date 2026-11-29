import { KnowledgeNormalizer } from './knowledge-normalizer';

describe('KnowledgeNormalizer', () => {
  it('retire les caractères refusés par PostgreSQL et garde les émojis valides', () => {
    const text = new KnowledgeNormalizer().normalize('Point\u0000 de\u0007 rassemblement\n🚨 \uD800fin');
    expect(text).toBe('Point de rassemblement\n🚨 fin');
    expect(text).not.toMatch(/\u0000/);
  });
});
