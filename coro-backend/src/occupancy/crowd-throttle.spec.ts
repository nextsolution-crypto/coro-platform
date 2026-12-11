import { Controller, Get, INestApplication, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { GLOBAL_THROTTLERS } from '../common/global-throttlers';
import { CrowdPinThrottle, CrowdThrottle } from './crowd-throttle';
import { OccupancyController } from './occupancy.controller';
import { OccupancyEmployeesController } from './occupancy-employees.controller';

// Test de charge : un bâtiment de 2 000 personnes dont tous les téléphones
// sortent par la même adresse IP (Wi-Fi de l'entreprise).
const PEOPLE = 2000;

@Controller('t')
class LoadController {
  @CrowdThrottle()
  @Post('checkin')
  checkin() {
    return { ok: true };
  }

  @CrowdThrottle()
  @Post('assembly-confirm')
  assembly() {
    return { ok: true };
  }

  @CrowdPinThrottle()
  @Post('identify')
  identify() {
    return { ok: true };
  }

  @Get('default')
  plain() {
    return { ok: true };
  }
}

async function burst(app: INestApplication, method: 'get' | 'post', path: string, count: number) {
  const server = await app.getUrl();
  let ok = 0;
  let limited = 0;
  for (let i = 0; i < count; i += 50) {
    const statuses = await Promise.all(
      Array.from({ length: Math.min(50, count - i) }, () =>
        request(server)[method](path).then((res) => res.status),
      ),
    );
    for (const status of statuses) {
      if (status === 429) limited++;
      else if (status < 300) ok++;
    }
  }
  return { ok, limited };
}

describe('Sentinelle à grande échelle — limites par adresse IP', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(GLOBAL_THROTTLERS)],
      controllers: [LoadController],
      providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
  });

  afterEach(async () => {
    await app.close();
  });

  it('accepte 2 000 pointages depuis une même adresse', async () => {
    expect(await burst(app, 'post', '/t/checkin', PEOPLE)).toEqual({ ok: PEOPLE, limited: 0 });
  }, 60_000);

  it('accepte 2 000 confirmations « en sécurité » en quelques secondes depuis une même adresse', async () => {
    expect(await burst(app, 'post', '/t/assembly-confirm', PEOPLE)).toEqual({ ok: PEOPLE, limited: 0 });
  }, 60_000);

  it('accepte une pointe de saisies de NIP mais reste bornée', async () => {
    const result = await burst(app, 'post', '/t/identify', 700);
    expect(result.ok).toBe(600);
    expect(result.limited).toBe(100);
  }, 60_000);

  it('garde la limite globale ailleurs (120 par minute)', async () => {
    const result = await burst(app, 'get', '/t/default', 150);
    expect(result).toEqual({ ok: 120, limited: 30 });
  }, 60_000);
});

describe('Routes publiques Sentinelle couvertes par la limite « foule »', () => {
  const crowdShort = (target: any, handler: string) =>
    Reflect.getMetadata('THROTTLER:LIMITshort', target.prototype[handler]);

  it.each([
    [OccupancyController, 'checkIn'],
    [OccupancyController, 'checkOut'],
    [OccupancyController, 'resolveToken'],
    [OccupancyController, 'searchForCheckout'],
    [OccupancyController, 'getActiveIncidentForKiosk'],
    [OccupancyEmployeesController, 'issuePresenceChallenge'],
    [OccupancyEmployeesController, 'startPresenceSession'],
    [OccupancyEmployeesController, 'startOfflinePresenceSession'],
    [OccupancyEmployeesController, 'recordKioskOfflinePresence'],
    [OccupancyEmployeesController, 'getAssemblyPoint'],
    [OccupancyEmployeesController, 'confirmAtAssemblyPoint'],
    [OccupancyEmployeesController, 'getEvacuationSelfLink'],
    [OccupancyEmployeesController, 'confirmEvacuationSelfLink'],
    [OccupancyEmployeesController, 'confirmPresenceSession'],
    [OccupancyEmployeesController, 'checkinByEmployeeQr'],
    [OccupancyEmployeesController, 'checkinByInvitationQr'],
    [OccupancyEmployeesController, 'checkoutByQr'],
  ])('%p.%s tient 2 000 personnes', (controller, handler) => {
    expect(crowdShort(controller, handler)).toBeGreaterThanOrEqual(PEOPLE);
  });

  it('la saisie du NIP est relevée mais plus serrée que les autres routes', () => {
    const limit = crowdShort(OccupancyEmployeesController, 'identifyPresenceSession');
    expect(limit).toBeGreaterThanOrEqual(300);
    expect(limit).toBeLessThan(PEOPLE);
  });
});
