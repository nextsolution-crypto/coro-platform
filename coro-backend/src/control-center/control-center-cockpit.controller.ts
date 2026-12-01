import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { PlatformRolesGuard } from '../auth/platform-roles.guard';
import { SuperAdminOnly } from '../auth/platform-roles.decorator';
import { ControlCenterSettingsDto } from './control-center.dto';
import { ControlCenterCockpitService } from './control-center-cockpit.service';
import { ControlCenterWatchService } from './control-center-watch.service';
import { CommercialSalesService } from './commercial-sales.service';

/**
 * Centre de contrôle du fondateur (lecture du cockpit) et réglages de sa veille
 * (résumé quotidien, SMS critique). Réservé au super admin.
 */
@Controller('admin/v1/control-center')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class ControlCenterCockpitController {
  constructor(
    private readonly cockpitService: ControlCenterCockpitService,
    private readonly watch: ControlCenterWatchService,
  ) {}

  @Get('cockpit')
  cockpit(@Query('refresh') refresh?: string) {
    return this.cockpitService.cockpit(new Date(), refresh === '1');
  }

  @Get('watch-settings')
  async settings(@Request() req: { user: { userId: string } }) {
    return {
      settings: await this.watch.settings(),
      recipients: await this.watch.recipientSummary(req.user.userId),
    };
  }

  @Put('watch-settings')
  updateSettings(
    @Body() body: ControlCenterSettingsDto,
    @Request() req: { user: { userId: string } },
  ) {
    return this.watch.updateSettings(body, req.user.userId);
  }

  /** Envoie le résumé maintenant, à soi seulement (essai). */
  @Post('digest/test')
  @Throttle({ short: { ttl: 60_000, limit: 2 } })
  sendTestDigest(@Request() req: { user: { userId: string } }) {
    return this.watch.sendDigest(req.user.userId);
  }
}

/** Tableau de vente (entonnoir, relances, évolution). Lecture seule, super admin. */
@Controller('admin/v1/commercial')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class CommercialSalesController {
  constructor(private readonly salesService: CommercialSalesService) {}

  @Get('sales')
  sales() {
    return this.salesService.sales(new Date());
  }

  @Get('contracts-portfolio')
  contractsPortfolio() {
    return this.salesService.contractsPortfolio(new Date());
  }
}
