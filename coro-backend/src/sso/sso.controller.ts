import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { Response } from 'express';
import { applySessionCookies } from '../auth/advisor-session-cookie';
import { SuperAdminOnly } from '../auth/platform-roles.decorator';
import { PlatformRolesGuard } from '../auth/platform-roles.guard';
import { SsoLoginError, SsoService } from './sso.service';

export class SsoDiscoverDto {
  @IsString() @MaxLength(254) email!: string;
}

export class SsoConfigDto {
  @IsOptional() @IsString() @MaxLength(40) providerLabel?: string;
  @IsOptional() @IsString() @MaxLength(300) issuer?: string;
  @IsOptional() @IsString() @MaxLength(200) clientId?: string;
  @IsOptional() @IsString() @MaxLength(500) clientSecret?: string;
  @IsOptional()
  @IsIn(['client_secret_basic', 'client_secret_post'])
  tokenAuthMethod?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  emailDomains?: string[];
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() enforced?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(24) sessionHours?: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

/** Connexion unique : routes publiques du flux OIDC. */
@Controller('auth/sso')
export class SsoLoginController {
  constructor(private readonly sso: SsoService) {}

  @Post('discover')
  @Throttle({ short: { ttl: 60000, limit: 20 } })
  discover(@Body() body: SsoDiscoverDto) {
    return this.sso.discover(body.email);
  }

  @Get('start')
  @Throttle({ short: { ttl: 60000, limit: 10 } })
  async start(@Query('email') email: string, @Res() res: Response) {
    try {
      res.redirect(302, await this.sso.start(String(email || '')));
    } catch (error) {
      res.redirect(302, this.failure(error));
    }
  }

  @Get('callback')
  @Throttle({ short: { ttl: 60000, limit: 20 } })
  async callback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Res() res: Response,
  ) {
    try {
      const session = await this.sso.callback({ code, state, error });
      applySessionCookies(res, session);
      res.setHeader('Cache-Control', 'no-store');
      res.redirect(302, `${this.sso.appUrl()}/sso/complete`);
    } catch (failure) {
      res.redirect(302, this.failure(failure));
    }
  }

  private failure(error: unknown) {
    const code = error instanceof SsoLoginError ? error.code : 'sso_failed';
    return `${this.sso.appUrl()}/login?sso_error=${encodeURIComponent(code)}`;
  }
}

/** Configuration par organisation : super-administrateur seulement. */
@Controller('admin/v1/organizations/:organizationId/sso')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class SsoAdminController {
  constructor(private readonly sso: SsoService) {}

  @Get()
  get(@Param('organizationId') organizationId: string) {
    return this.sso.getConfig(organizationId);
  }

  @Put()
  save(
    @Param('organizationId') organizationId: string,
    @Body() body: SsoConfigDto,
    @Request() req: { user: { userId: string } },
  ) {
    return this.sso.saveConfig(organizationId, req.user.userId, body);
  }

  @Post('test')
  test(@Param('organizationId') organizationId: string) {
    return this.sso.testConfig(organizationId);
  }
}
