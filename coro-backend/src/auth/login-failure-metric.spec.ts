import { loginFailureMetric } from './auth.service';

describe('Classement des échecs de connexion', () => {
  it('ignore les sondes de déploiement (.invalid)', () => {
    expect(loginFailureMetric('release-smoke-nonexistent@example.invalid', false)).toBe('auth.platform.probe');
    expect(loginFailureMetric(' Maintenance-Smoke@Example.INVALID ', false)).toBe('auth.platform.probe');
  });
  it('sépare les adresses inconnues des mauvais mots de passe', () => {
    expect(loginFailureMetric('inconnu@exemple.com', false)).toBe('auth.platform.login_failed_unknown');
    expect(loginFailureMetric('conseiller@exemple.com', true)).toBe('auth.platform.login_failed');
    expect(loginFailureMetric(undefined, false)).toBe('auth.platform.login_failed_unknown');
  });
});
