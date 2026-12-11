import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
  Query,
  Res,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { CrowdPinThrottle, CrowdThrottle } from './crowd-throttle';
import type { Response } from 'express';
import { OccupancyEmployeesService } from './occupancy-employees.service';
import { PresenceFlowService } from './presence-flow.service';
import { KioskHealthService } from './kiosk-health.service';
import { AssemblyPointService } from './assembly-point.service';
import { OperationalContinuityAccess } from '../auth/organization-access.decorator';

@Controller('occupancy')
@OperationalContinuityAccess()
export class OccupancyEmployeesController {
  constructor(
    private readonly service: OccupancyEmployeesService,
    private readonly presenceFlow: PresenceFlowService,
    private readonly kioskHealth: KioskHealthService,
    private readonly assemblyPoints: AssemblyPointService,
  ) {}

  @CrowdThrottle()
  @Get('presence/challenge/:displayToken')
  issuePresenceChallenge(@Param('displayToken') displayToken: string) {
    return this.presenceFlow.issueChallenge(displayToken);
  }

  @CrowdThrottle()
  @Post('presence/session/start')
  startPresenceSession(@Body() body: any, @Request() req: any) {
    return this.presenceFlow.start(
      body.sessionId,
      body.challenge,
      this.readCookie(req, 'coro_presence_device'),
    );
  }

  // QR fabriqué par la borne hors ligne (mode dégradé Sentinelle).
  @CrowdThrottle()
  @Post('presence/session/start-offline')
  startOfflinePresenceSession(@Body() body: any, @Request() req: any) {
    return this.presenceFlow.startOffline(
      body.challenge,
      this.readCookie(req, 'coro_presence_device'),
    );
  }

  // Signe de vie de la borne : état (batterie, alimentation, pointages en
  // attente) et journal noté par la borne (démarrage, réseau, alimentation).
  // Plusieurs bornes d'un même bâtiment partagent souvent une adresse.
  @Throttle({ short: { ttl: 60_000, limit: 300 }, long: { ttl: 3_600_000, limit: 12_000 } })
  @Post('kiosk/heartbeat')
  recordKioskHeartbeat(@Body() body: any) {
    return this.kioskHealth.recordHeartbeat(body);
  }

  // Panne totale : liste gardée par la borne et pointages employés transmis
  // au retour du réseau (mode dégradé Sentinelle).
  @Throttle({ short: { ttl: 60_000, limit: 60 } })
  @Get('kiosk/:kioskToken/offline-roster')
  getKioskOfflineRoster(@Param('kioskToken') kioskToken: string) {
    return this.presenceFlow.offlineRoster(kioskToken);
  }

  @CrowdThrottle()
  @Post('kiosk/offline-presence')
  recordKioskOfflinePresence(@Body() body: any) {
    return this.presenceFlow.recordOfflineKioskPresence(body);
  }

  // Point de rassemblement (lot 2) : le QR affiché au point est scanné par
  // chacun. Sous /presence pour recevoir le cookie du téléphone reconnu.
  @CrowdThrottle()
  @Get('presence/assembly/:token')
  getAssemblyPoint(@Param('token') token: string, @Request() req: any) {
    return this.assemblyPoints.publicPointInfo(token, this.readCookie(req, 'coro_presence_device'));
  }

  @CrowdThrottle()
  @Post('presence/assembly/:token/confirm')
  confirmAtAssemblyPoint(@Param('token') token: string, @Body() body: any, @Request() req: any) {
    return this.assemblyPoints.confirmAtPoint(token, body, this.readCookie(req, 'coro_presence_device'));
  }

  // Lien personnel reçu par SMS ou courriel pendant une évacuation.
  @CrowdThrottle()
  @Get('evacuation-self/:token')
  getEvacuationSelfLink(@Param('token') token: string) {
    return this.assemblyPoints.selfLinkInfo(token);
  }

  @CrowdThrottle()
  @Post('evacuation-self/:token')
  confirmEvacuationSelfLink(@Param('token') token: string, @Body() body: any) {
    return this.assemblyPoints.confirmSelfLink(token, body);
  }

  // NIP : 5 essais par transaction et verrou par bâtiment dans
  // PresenceFlowService (audit M5-02) ; limite par adresse adaptée aux
  // bâtiments où tout le monde partage le Wi-Fi (crowd-throttle.ts).
  @CrowdPinThrottle()
  @Post('presence/session/identify')
  identifyPresenceSession(@Body() body: any) {
    return this.presenceFlow.identify(body.sessionId, body.pin);
  }

  @CrowdThrottle()
  @Post('presence/session/confirm')
  async confirmPresenceSession(
    @Body() body: any,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.presenceFlow.confirm(
      body.sessionId,
      body.action,
      body.idempotencyKey,
      body.rememberDevice === true,
    );
    if (result.deviceToken) {
      response.cookie('coro_presence_device', result.deviceToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 30 * 24 * 60 * 60 * 1000,
        path: '/api/occupancy/presence',
      });
    }
    const { deviceToken: _secret, ...safeResult } = result;
    return safeResult;
  }

  @CrowdThrottle()
  @Post('presence/device/forget')
  async forgetPresenceDevice(
    @Request() req: any,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.presenceFlow.forgetDevice(
      this.readCookie(req, 'coro_presence_device'),
    );
    response.clearCookie('coro_presence_device', {
      path: '/api/occupancy/presence',
    });
    return { forgotten: true };
  }

  // ── Routes publiques (borne kiosque) ─────────────────────────────────────

  @CrowdThrottle()
  @Post('qr/employee')
  checkinByEmployeeQr(@Body() body: any) {
    return this.service.checkinByQrToken(body.qrToken, body.kioskToken);
  }

  @CrowdThrottle()
  @Post('qr/invitation')
  checkinByInvitationQr(@Body() body: any) {
    return this.service.checkinByInvitationToken(body.qrToken, body.kioskToken);
  }

  @CrowdThrottle()
  @Post('qr/checkout')
  checkoutByQr(@Body() body: any) {
    return this.service.checkoutByQrToken(body.qrToken, body.kioskToken);
  }

  @Post('presence/pin')
  checkinByPin() {
    throw new BadRequestException(
      'Ce parcours a été remplacé. Scannez le QR temporaire affiché à la borne.',
    );
  }

  // ── Routes protégées (portail client) ─────────────────────────────────────

  @UseGuards(AuthGuard('jwt'))
  @Get('buildings/:buildingId/presence-displays')
  listPresenceDisplays(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.presenceFlow.listDisplays(buildingId, req.user.organizationId);
  }

  @UseGuards(AuthGuard('jwt'))
  @Post('buildings/:buildingId/presence-displays')
  createPresenceDisplay(
    @Param('buildingId') buildingId: string,
    @Body() body: any,
    @Request() req: any,
  ) {
    return this.presenceFlow.createDisplay(
      buildingId,
      req.user.organizationId,
      body.label,
    );
  }

  @UseGuards(AuthGuard('jwt'))
  @Get('buildings/:buildingId/employees')
  getEmployees(@Param('buildingId') buildingId: string, @Request() req: any) {
    return this.service.getEmployees(buildingId, req.user.organizationId);
  }

  @UseGuards(AuthGuard('jwt'))
  @Post('employees')
  createEmployee(@Body() body: any, @Request() req: any) {
    return this.service.createEmployee(body, req.user.organizationId);
  }

  @UseGuards(AuthGuard('jwt'))
  @Put('employees/:id')
  updateEmployee(
    @Param('id') id: string,
    @Body() body: any,
    @Request() req: any,
  ) {
    return this.service.updateEmployee(id, body, req.user.organizationId);
  }

  @UseGuards(AuthGuard('jwt'))
  @Delete('employees/:id')
  deleteEmployee(@Param('id') id: string, @Request() req: any) {
    return this.service.deleteEmployee(id, req.user.organizationId);
  }

  @UseGuards(AuthGuard('jwt'))
  @Get('buildings/:buildingId/invitations')
  getInvitations(@Param('buildingId') buildingId: string, @Request() req: any) {
    return this.service.getInvitations(buildingId, req.user.organizationId);
  }

  @UseGuards(AuthGuard('jwt'))
  @Post('invitations')
  createInvitation(@Body() body: any, @Request() req: any) {
    return this.service.createInvitation(
      body,
      req.user.organizationId,
      req.user.sub,
    );
  }

  @CrowdThrottle()
  @Get('qr/info/:token')
  resolveQrInfo(@Param('token') token: string) {
    return this.service.resolveQrInfo(token);
  }

  private readCookie(req: any, name: string): string | undefined {
    const raw = String(req.headers?.cookie || '');
    const prefix = `${name}=`;
    const value = raw
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix));
    return value ? decodeURIComponent(value.slice(prefix.length)) : undefined;
  }
}
