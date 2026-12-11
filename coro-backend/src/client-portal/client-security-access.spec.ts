import {
  isSecurityRouteAllowed,
  normalizedRequestPath,
} from './client-security-access';

describe('Comptes sécurité du portail client — refus par défaut', () => {
  const allowed = (role: any, method: string, url: string) =>
    isSecurityRouteAllowed(role, method, normalizedRequestPath({ originalUrl: url }));

  it.each([
    ['GET', '/api/client-auth/me'],
    ['GET', '/api/client-portal/buildings'],
    ['GET', '/api/client-portal/buildings/b1/sentinelle/occupancy/current'],
    ['POST', '/api/client-portal/buildings/b1/sentinelle/evacuation/trigger'],
    ['POST', '/api/client-portal/buildings/b1/sentinelle/invitations'],
    ['GET', '/api/client-portal/buildings/b1/sentinelle/employees'],
    ['POST', '/api/client-portal/buildings/b1/panic'],
    ['POST', '/api/client-portal/incidents/trigger'],
    ['GET', '/api/client-portal/incidents/buildings/b1/active-all?x=1'],
    ['POST', '/api/client-portal/organizations/o1/incident-reports'],
    ['GET', '/api/client-portal/organizations/o1/operational-capabilities'],
    ['POST', '/api/client-portal/organizations/o1/operational-shifts/s1/handover'],
    ['POST', '/api/client-portal/knowledge/ask'],
    ['GET', '/api/client-portal/projects/p1/official/fr'],
    ['GET', '/api/client-portal/notifications'],
    ['GET', '/api/client-portal/pilot-policy'],
    ['POST', '/api/client-portal/user-manual/ask'],
    ['GET', '/api/project-files/client/offline/config'],
    ['POST', '/api/project-files/client/offline/devices'],
    ['GET', '/api/client-portal/buildings/b1/resilience-history'],
  ])('un agent peut %s %s', (method, url) => {
    expect(allowed('SECURITY_AGENT', method, url)).toBe(true);
  });

  it.each([
    ['POST', '/api/client-portal/projects/p1/sign'],
    ['POST', '/api/client-portal/projects/p1/refuse'],
    ['POST', '/api/client-portal/projects/p1/comments'],
    ['GET', '/api/client-portal/dashboard'],
    ['GET', '/api/client-portal/team'],
    ['POST', '/api/client-portal/team/security-accounts'],
    ['GET', '/api/client-portal/intelligence/overview'],
    ['POST', '/api/client-portal/corrective-actions'],
    ['GET', '/api/client-portal/annual-reviews'],
    ['GET', '/api/client-portal/partner-mandates'],
    ['GET', '/api/client-portal/display/plans'],
    ['GET', '/api/client-portal/network/portfolio'],
    ['PUT', '/api/client-portal/buildings/b1/population/configuration'],
    ['POST', '/api/client-portal/employees/import-csv'],
    ['POST', '/api/client-portal/buildings/b1/sentinelle/employees'],
    ['DELETE', '/api/client-portal/buildings/b1/sentinelle/employees/e1'],
    ['POST', '/api/client-portal/buildings/b1/sentinelle/alarm-token/regenerate'],
    ['POST', '/api/client-portal/buildings/b1/sentinelle/alarm-token/stop-supervision'],
    ['GET', '/api/project-files/p1/files'],
    ['POST', '/api/client-portal/user-manual/feedback'],
  ])('un agent ne peut pas %s %s', (method, url) => {
    expect(allowed('SECURITY_AGENT', method, url)).toBe(false);
  });

  it('un superviseur gère le registre des personnes', () => {
    expect(
      allowed('SECURITY_SUPERVISOR', 'POST', '/api/client-portal/buildings/b1/sentinelle/employees'),
    ).toBe(true);
    expect(
      allowed('SECURITY_MANAGER', 'PUT', '/api/client-portal/buildings/b1/sentinelle/employees/e1'),
    ).toBe(true);
    expect(
      allowed('SECURITY_SUPERVISOR', 'POST', '/api/client-portal/employees/import-csv'),
    ).toBe(true);
    expect(
      allowed('SECURITY_SUPERVISOR', 'POST', '/api/client-portal/projects/p1/sign'),
    ).toBe(false);
  });

  it('ignore les tentatives de contournement par le chemin', () => {
    expect(
      allowed('SECURITY_AGENT', 'POST', '/api/client-portal/projects/p1/sign/../official/fr'),
    ).toBe(false);
    expect(allowed('SECURITY_AGENT', 'GET', '/api/client-portal/dashboard/')).toBe(false);
  });
});
