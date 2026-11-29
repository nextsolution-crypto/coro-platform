import { KnowledgeNormalizer } from './knowledge-normalizer';

describe('KnowledgeNormalizer', () => {
  it('retire les caractères refusés par PostgreSQL et garde les émojis valides', () => {
    const text = new KnowledgeNormalizer().normalize('Point\u0000 de\u0007 rassemblement\n🚨 \uD800fin');
    expect(text).toBe('Point de rassemblement\n🚨 fin');
    expect(text).not.toMatch(/\u0000/);
  });
});

import { ingestionErrorCode } from './knowledge-ingestion.service';

describe('ingestionErrorCode', () => {
  it('donne un code diagnostique sans contenu', () => {
    expect(ingestionErrorCode(new Error('OCR_DISABLED'))).toBe('OCR_DISABLED');
    expect(ingestionErrorCode(Object.assign(new Error('Unique constraint failed on ...'), { code: 'P2002' }))).toBe('DB_P2002');
    class PrismaClientUnknownRequestError extends Error { name = 'PrismaClientUnknownRequestError'; }
    expect(ingestionErrorCode(new PrismaClientUnknownRequestError('invalid byte sequence'))).toBe('EXTRACTION_FAILED_PRISMA_CLIENT_UNKNOWN_REQUEST_ERROR');
    expect(ingestionErrorCode(new Error('quelque chose'))).toBe('EXTRACTION_FAILED');
  });
});
