import { Controller, Post, Get, Put, Delete, Body, Param, Query, UseGuards, Request, Headers } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { GeneratorService } from './generator.service';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { ValidationService } from './validation.service';
import { CustomSectionsService } from './custom-sections.service';

@Controller('generator')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class GeneratorController {
  constructor(
    private generatorService: GeneratorService,
    private validationService: ValidationService,
    private customSections: CustomSectionsService,
  ) {}

  @Post('generate/:projectId')
  generate(
    @Param('projectId') projectId: string,
    @Body() config: any,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Headers('x-expected-document-version') expectedVersion: string | undefined,
    @Request() req: any,
  ) {
    return this.generatorService.generateAndSave(projectId, config, req.user, {
      idempotencyKey,
      expectedDocumentVersion: expectedVersion,
    });
  }

  // ── Module 4 : rôles absents de l'organigramme et reprises ──
  @Get('role-coverage/:projectId')
  roleCoverage(@Param('projectId') projectId: string, @Request() req: any) {
    return this.generatorService.getRoleCoverage(projectId, req.user);
  }

  @Put('role-coverage/:projectId')
  saveRoleCoverage(
    @Param('projectId') projectId: string,
    @Body() body: { assignments?: Record<string, string>; expectedLockVersion?: number },
    @Request() req: any,
  ) {
    return this.generatorService.saveRoleCoverage(projectId, body, req.user);
  }

  @Get('document/:projectId')
  getDocument(@Param('projectId') projectId: string, @Request() req: any) {
    return this.generatorService.getDocument(projectId, req.user);
  }

  @Put('document/:documentId/module/:moduleId/section/:sectionId')
  updateSection(
    @Param('documentId') documentId: string,
    @Param('moduleId') moduleId: string,
    @Param('sectionId') sectionId: string,
    @Body()
    body: { content: string; language?: string; expectedLockVersion: number },
    @Request() req: any,
  ) {
    return this.generatorService.updateModuleContent(
      documentId,
      moduleId,
      sectionId,
      body.content,
      body.language || 'fr',
      body.expectedLockVersion,
      req.user,
    );
  }

  // ── Sections personnalisées (insérées n'importe où, FR/EN, dans le PDF) ──
  // Routes précises déclarées avant les routes à paramètre.
  @Get('custom-section-templates')
  listCustomSectionTemplates(@Query('documentType') documentType: string | undefined, @Request() req: any) {
    return this.customSections.listTemplates(req.user, documentType);
  }

  @Post('custom-section-templates')
  saveCustomSectionTemplate(@Body() body: any, @Request() req: any) {
    return this.customSections.saveTemplate(body ?? {}, req.user);
  }

  @Delete('custom-section-templates/:templateId')
  removeCustomSectionTemplate(@Param('templateId') templateId: string, @Request() req: any) {
    return this.customSections.removeTemplate(templateId, req.user);
  }

  @Get('custom-sections/sources/:projectId')
  customSectionSources(@Param('projectId') projectId: string, @Request() req: any) {
    return this.customSections.copySources(projectId, req.user);
  }

  @Post('custom-sections/translate/:projectId')
  translateCustomSection(@Param('projectId') projectId: string, @Body() body: any, @Request() req: any) {
    return this.customSections.translate(projectId, body ?? {}, req.user);
  }

  @Post('document/:documentId/custom-sections')
  createCustomSection(@Param('documentId') documentId: string, @Body() body: any, @Request() req: any) {
    return this.customSections.create(documentId, body ?? {}, req.user);
  }

  @Put('document/:documentId/custom-sections/:sectionId/position')
  moveCustomSection(
    @Param('documentId') documentId: string,
    @Param('sectionId') sectionId: string,
    @Body() body: any,
    @Request() req: any,
  ) {
    return this.customSections.move(documentId, sectionId, body ?? {}, req.user);
  }

  @Put('document/:documentId/custom-sections/:sectionId')
  updateCustomSection(
    @Param('documentId') documentId: string,
    @Param('sectionId') sectionId: string,
    @Body() body: any,
    @Request() req: any,
  ) {
    return this.customSections.update(documentId, sectionId, body ?? {}, req.user);
  }

  @Delete('document/:documentId/custom-sections/:sectionId')
  removeCustomSection(
    @Param('documentId') documentId: string,
    @Param('sectionId') sectionId: string,
    @Body() body: any,
    @Request() req: any,
  ) {
    return this.customSections.remove(documentId, sectionId, body ?? {}, req.user);
  }

  @Get('validate/:projectId')
  validate(@Param('projectId') projectId: string, @Request() req: any) {
    return this.validationService.validate(projectId, req.user);
  }
}
