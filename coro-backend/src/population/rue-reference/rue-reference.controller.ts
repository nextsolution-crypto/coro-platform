import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PlatformRolesGuard } from '../../auth/platform-roles.guard';
import { SuperAdminOnly } from '../../auth/platform-roles.decorator';
import { RueReferenceService } from './rue-reference.service';

// Liste officielle de l'annexe 1 du RUE : réservée au fondateur.
@Controller('admin/v1/rue-reference')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class RueReferenceController {
  constructor(private readonly reference: RueReferenceService) {}

  @Get('status')
  status() {
    return this.reference.status();
  }

  @Post('preview')
  preview(@Body() body: { en?: unknown; fr?: unknown }) {
    return this.reference.preview(body);
  }

  @Post('apply')
  apply(@Body() body: { fingerprint?: string; en?: unknown; fr?: unknown }) {
    return this.reference.apply(body?.fingerprint ?? '', { en: body?.en, fr: body?.fr });
  }
}
