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
import type { Response } from 'express';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { SuperAdminOnly } from '../auth/platform-roles.decorator';
import { PlatformRolesGuard } from '../auth/platform-roles.guard';
import { DisplayContentService } from './display-content.service';
import type {
  AdvisorActor,
  ContentUploadInput,
  RotationSettingInput,
} from './display-content.service';

/** Envoie une image de contenu avec une politique stricte (aucun script, même pour un SVG). */
export function sendContentFile(
  res: Response,
  file: { bytes: Buffer; mimeType: string; sha256: string },
) {
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('ETag', `"${file.sha256}"`);
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox",
  );
  res.send(file.bytes);
}

/** CORO (super administrateur) : approbation, bibliothèque CORO, rotation par client, diffusion. */
@Controller('admin/v1/display-content')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class DisplayContentAdminController {
  constructor(private readonly service: DisplayContentService) {}

  @Get()
  list(@Query('status') status?: string) {
    return this.service.adminList(status);
  }

  @Post()
  create(
    @Body() body: ContentUploadInput,
    @Request() req: { user: { userId: string } },
  ) {
    return this.service.adminCreate(req.user.userId, body);
  }

  @Get('settings')
  settings() {
    return this.service.adminSettings();
  }

  @Put('settings/:clientId')
  updateSetting(
    @Param('clientId') clientId: string,
    @Body() body: RotationSettingInput,
    @Request() req: { user: { userId: string } },
  ) {
    return this.service.adminUpdateSetting(req.user.userId, clientId, body);
  }

  @Post('demo/:clientId')
  installDemo(
    @Param('clientId') clientId: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.service.adminInstallDemo(req.user.userId, clientId);
  }

  @Get('report')
  report(@Query('from') from?: string, @Query('to') to?: string) {
    return this.service.adminReport(from, to);
  }

  @Post(':id/review')
  review(
    @Param('id') id: string,
    @Body() body: { decision?: string; note?: string },
    @Request() req: { user: { userId: string } },
  ) {
    return this.service.adminReview(
      req.user.userId,
      id,
      body.decision ?? '',
      body.note,
    );
  }

  @Post(':id/retire')
  retire(
    @Param('id') id: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.service.adminRetire(req.user.userId, id);
  }

  @Get(':id/file')
  async file(@Param('id') id: string, @Res() res: Response) {
    sendContentFile(res, await this.service.adminFile(id));
  }
}

/** Conseiller (application) : contenus de rotation des clients de son organisation. */
@Controller('organizations/:organizationId/display-content')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class DisplayContentAdvisorController {
  constructor(private readonly service: DisplayContentService) {}

  @Get()
  workspace(
    @Param('organizationId') organizationId: string,
    @Request() req: { user: AdvisorActor },
  ) {
    return this.service.advisorWorkspace(req.user, organizationId);
  }

  @Post('clients/:clientId')
  submit(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
    @Body() body: ContentUploadInput,
    @Request() req: { user: AdvisorActor },
  ) {
    return this.service.advisorSubmit(req.user, organizationId, clientId, body);
  }

  @Post(':id/retire')
  retire(
    @Param('organizationId') organizationId: string,
    @Param('id') id: string,
    @Request() req: { user: AdvisorActor },
  ) {
    return this.service.advisorRetire(req.user, organizationId, id);
  }

  @Get(':id/file')
  async file(
    @Param('organizationId') organizationId: string,
    @Param('id') id: string,
    @Request() req: { user: AdvisorActor },
    @Res() res: Response,
  ) {
    sendContentFile(
      res,
      await this.service.advisorFile(req.user, organizationId, id),
    );
  }
}
