import { Body, Controller, Get, Param, Post, Put, Query, Request, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { SuperAdminOnly } from '../auth/platform-roles.decorator';
import { PlatformRolesGuard } from '../auth/platform-roles.guard';
import { QuickBooksService } from './quickbooks.service';

type Req = { user: { userId: string } };

export class QuickBooksCredentialsDto {
  @IsIn(['SANDBOX', 'PRODUCTION']) environment!: 'SANDBOX' | 'PRODUCTION';
  @IsString() @IsNotEmpty() @MaxLength(200) clientId!: string;
  @IsOptional() @IsString() @MaxLength(200) clientSecret?: string;
  @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}

export class QuickBooksMappingDto {
  @IsString() @IsNotEmpty() @MaxLength(40) itemId!: string;
  @IsString() @IsNotEmpty() @MaxLength(200) itemName!: string;
  @IsString() @IsNotEmpty() @MaxLength(40) taxCodeId!: string;
  @IsString() @IsNotEmpty() @MaxLength(200) taxCodeName!: string;
  @IsBoolean() syncEnabled!: boolean;
  @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}

export class QuickBooksReasonDto {
  @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}

/** Réglages de la synchronisation QuickBooks (fondateur seulement). */
@Controller('admin/v1/quickbooks')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class QuickBooksController {
  constructor(private readonly service: QuickBooksService) {}

  @Get()
  status() { return this.service.status(); }

  @Put('credentials')
  credentials(@Body() d: QuickBooksCredentialsDto, @Request() r: Req) { return this.service.saveCredentials(d, r.user); }

  @Post('connect')
  connect(@Request() r: Req) { return this.service.startConnect(r.user); }

  @Post('disconnect')
  disconnect(@Body() d: QuickBooksReasonDto, @Request() r: Req) { return this.service.disconnect(d.reason, r.user); }

  @Get('references')
  references() { return this.service.references(); }

  @Put('mapping')
  mapping(@Body() d: QuickBooksMappingDto, @Request() r: Req) { return this.service.saveMapping(d, r.user); }

  /** Lance un passage maintenant (le même que celui des 5 minutes). */
  @Post('sync')
  sync() { return this.service.sync(); }

  @Post('records/:id/retry')
  retry(@Param('id') id: string, @Request() r: Req) { return this.service.retry(id, r.user); }
}

/**
 * Retour d'Intuit après l'autorisation (navigateur du fondateur, sans
 * jeton CORO) : protégé par le jeton d'état à usage unique de 10 minutes.
 */
@Controller('admin/v1/quickbooks/callback')
export class QuickBooksCallbackController {
  constructor(private readonly service: QuickBooksService) {}

  @Get()
  async callback(
    @Query() query: { code?: string; state?: string; realmId?: string; error?: string },
    @Res() res: Response,
  ) {
    res.redirect(302, await this.service.completeConnect(query));
  }
}
