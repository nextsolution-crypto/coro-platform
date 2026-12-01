import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { SuperAdminOnly } from '../auth/platform-roles.decorator';
import { PlatformRolesGuard } from '../auth/platform-roles.guard';
import { SmsBillingService } from './sms-billing.service';

type Req = { user: { userId: string } };

export class UpdateSmsBillingSettingsDto {
  @IsBoolean() enabled!: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10_000_000) creditCostMicros?: number | null;
  @Type(() => Number) @IsInt() @Min(0) @Max(500) markupPercent!: number;
  @IsString() @Length(1, 500) reason!: string;
}

@Controller('admin/v1/commercial/sms-billing')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class SmsBillingController {
  constructor(private readonly service: SmsBillingService) {}

  @Get()
  overview() {
    return this.service.overview();
  }

  @Post('settings')
  settings(@Body() dto: UpdateSmsBillingSettingsDto, @Request() req: Req) {
    return this.service.updateSettings(
      { enabled: dto.enabled, creditCostMicros: dto.creditCostMicros ?? null, markupPercent: dto.markupPercent, reason: dto.reason },
      req.user,
    );
  }

  /** Prépare maintenant les brouillons de facture des mois terminés (idempotent). */
  @Post('run')
  run(@Request() req: Req) {
    return this.service.run(new Date(), req.user);
  }
}
