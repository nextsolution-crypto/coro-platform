import { Controller, Get, Post, Put, Delete, Body, Param, UseGuards, Request, ForbiddenException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ChangelogService } from './changelog.service';
import type { ChangelogInput } from './changelog.service';

@Controller('changelog')
@UseGuards(AuthGuard('jwt'))
export class ChangelogController {
  constructor(private changelogService: ChangelogService) {}

  private assertSuperAdmin(req: any) {
    if (req.user.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Accès réservé au super-administrateur.');
    }
  }

  /** Nouveautés destinées aux conseillers (tout utilisateur de l'app). Déclarée avant ':id'. */
  @Get('feed')
  feed() {
    return this.changelogService.feed('ADVISORS');
  }

  @Get()
  findAll(@Request() req: any) {
    this.assertSuperAdmin(req);
    return this.changelogService.findAll();
  }

  @Post()
  create(@Body() body: ChangelogInput, @Request() req: any) {
    this.assertSuperAdmin(req);
    return this.changelogService.create(body);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() body: ChangelogInput, @Request() req: any) {
    this.assertSuperAdmin(req);
    return this.changelogService.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Request() req: any) {
    this.assertSuperAdmin(req);
    return this.changelogService.remove(id);
  }
}
