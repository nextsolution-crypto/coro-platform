import { Body, Controller, Get, Param, Patch, Post, Request, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SuperAdminOnly } from '../auth/platform-roles.decorator';
import { PlatformRolesGuard } from '../auth/platform-roles.guard';
import { PrivacyIncidentsService } from './privacy-incidents.service';
import type { PrivacyIncidentInput } from './privacy-incidents.service';

/** Registre des incidents de confidentialité : super administrateur seulement, aucune suppression. */
@Controller('admin/v1/privacy-incidents')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class PrivacyIncidentsController {
  constructor(private readonly service: PrivacyIncidentsService) {}

  @Get()
  list() {
    return this.service.list();
  }

  @Get('export')
  async export(@Res() res: any) {
    const csv = await this.service.exportCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="registre-incidents-confidentialite.csv"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(csv);
  }

  @Post()
  create(@Body() body: PrivacyIncidentInput, @Request() req: { user: { userId: string } }) {
    return this.service.create(body, req.user.userId);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: PrivacyIncidentInput, @Request() req: { user: { userId: string } }) {
    return this.service.update(id, body, req.user.userId);
  }
}
