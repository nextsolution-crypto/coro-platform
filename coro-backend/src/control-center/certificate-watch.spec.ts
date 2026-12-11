import { execFileSync } from 'child_process';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
import { inspectCertificate } from './platform-probes.service';

// Certificat jetable généré pour le test (openssl), jamais versionné.
function makeCert(days: number) {
  const dir = mkdtempSync(join(tmpdir(), 'coro-cert-'));
  try {
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
      '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'),
      '-days', String(days), '-subj', '/CN=coro-test',
    ], { stdio: 'ignore' });
    return readFileSync(join(dir, 'c.pem'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('Surveillance du certificat CORO AI', () => {
  it('lit la date d’expiration et le nom', () => {
    const pem = makeCert(40);
    const status = inspectCertificate('coro-ai-server', 'Certificat', '/x', new Date(), () => pem);
    expect(status).toEqual(
      expect.objectContaining({ available: true, subject: 'coro-test', issuer: 'coro-test' }),
    );
    if (status.available) expect(status.daysLeft).toBeGreaterThanOrEqual(39);
  });

  it('indique un certificat absent sans planter', () => {
    const status = inspectCertificate('k', 'Certificat', '/absent', new Date(), () => {
      throw new Error('ENOENT');
    });
    expect(status).toEqual(expect.objectContaining({ available: false }));
  });
});
