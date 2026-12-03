import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { DisplayPdfRenderJobService } from '../display-plans/display-pdf-render-job.service';
import { DisplayPlanPublicationService } from '../display-plans/display-plan-publication.service';
import { DisplayPlanRendererService } from '../display-plans/display-plan-renderer.service';
import { DisplayWebService } from '../display-web/display-web.service';
import { PrismaService } from '../prisma/prisma.service';
import type { SpatialActor } from '../spatial/spatial-authorization.service';
import { SpatialService } from '../spatial/spatial.service';
import { StorageService } from '../storage/storage.service';
import { DisplayServiceRequestsService } from './display-service-requests.service';

export interface TechnicianStartInput {
  buildingId?: string;
  floorId?: string | null;
  newFloorName?: string | null;
  locationId?: string | null;
  newLocationLabel?: string | null;
  projectFileId?: string;
  pageNumber?: number;
  orientation?: string;
  language?: string;
  serviceRequestId?: string | null;
}

export interface TechnicianFinalizeInput {
  youAreHereX?: number;
  youAreHereY?: number;
  orientationDegrees?: number;
  note?: string;
  serviceRequestId?: string | null;
}

const PDF_MAGIC = Buffer.from('%PDF-');
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const PROFILE_FOR = (width?: number | null, height?: number | null) => {
  if (!width || !height) return 'SOURCE_NATIVE' as const;
  if (width * 11 === height * 17) return 'ORIGINAL_17X11' as const;
  if (width * 9 === height * 16) return 'SCREEN_16X9' as const;
  if (width * 10 === height * 16) return 'SCREEN_16X10' as const;
  return 'SOURCE_NATIVE' as const;
};
const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const codeFrom = (value: string, fallback: string) => {
  const cleaned = value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return cleaned || fallback;
};

/**
 * Technicien CORO : met un plan à l'écran chez n'importe quel client en quelques étapes,
 * en réutilisant le circuit gouverné existant (emplacement, rendu PDF, approbation, publication).
 */
@Injectable()
export class DisplayTechnicianService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AdminAuditService,
    private readonly spatial: SpatialService,
    private readonly publications: DisplayPlanPublicationService,
    private readonly renderJobs: DisplayPdfRenderJobService,
    private readonly renderer: DisplayPlanRendererService,
    private readonly web: DisplayWebService,
    private readonly requests: DisplayServiceRequestsService,
  ) {}

  private actorFor(userId: string, organizationId: string): SpatialActor {
    return { userId, organizationId, role: 'SUPER_ADMIN' };
  }

  private async building(buildingId: string) {
    const building = await this.prisma.building.findUnique({
      where: { id: buildingId },
      select: {
        id: true,
        name: true,
        organizationId: true,
        clientId: true,
        isActive: true,
      },
    });
    if (!building) throw new NotFoundException('Bâtiment introuvable.');
    return building;
  }

  /** Tous les clients, bâtiments, étages, écrans et plans en ligne. */
  async overview() {
    const clients = await this.prisma.client.findMany({
      where: { buildings: { some: { isActive: true } } },
      select: {
        id: true,
        name: true,
        organization: { select: { id: true, name: true } },
        buildings: {
          where: { isActive: true },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            city: true,
            spatialFloors: {
              where: { status: 'ACTIVE' },
              orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
              select: {
                id: true,
                name: true,
                displayLocations: {
                  where: { status: 'ACTIVE' },
                  orderBy: { label: 'asc' },
                  select: {
                    id: true,
                    label: true,
                    code: true,
                    publicDisplayId: true,
                    youAreHereX: true,
                    youAreHereY: true,
                    orientationDegrees: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
    });
    const locationIds = clients.flatMap((c) =>
      c.buildings.flatMap((b) =>
        b.spatialFloors.flatMap((f) => f.displayLocations.map((l) => l.id)),
      ),
    );
    const [published, sessions] = await Promise.all([
      this.prisma.displayPlanPublication.findMany({
        where: { locationId: { in: locationIds }, status: 'PUBLISHED' },
        orderBy: { versionNumber: 'desc' },
        select: {
          id: true,
          locationId: true,
          versionNumber: true,
          publishedAt: true,
          projectFile: { select: { name: true } },
        },
      }),
      this.prisma.displayWebSession.findMany({
        where: {
          locationId: { in: locationIds },
          status: 'ACTIVE',
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { locationId: true, lastSeenAt: true },
      }),
    ]);
    return clients.map((client) => ({
      id: client.id,
      name: client.name,
      organizationId: client.organization.id,
      organizationName: client.organization.name,
      buildings: client.buildings.map((b) => ({
        id: b.id,
        name: b.name,
        city: b.city,
        floors: b.spatialFloors.map((f) => ({
          id: f.id,
          name: f.name,
          screens: f.displayLocations.map((l) => {
            const plan = published.find((p) => p.locationId === l.id);
            const seen = sessions
              .filter((s) => s.locationId === l.id)
              .map((s) => s.lastSeenAt?.getTime() ?? 0)
              .sort((a, b) => b - a)[0];
            return {
              id: l.id,
              label: l.label,
              url: l.publicDisplayId
                ? `https://display.getcoro.io/d/${l.publicDisplayId}`
                : null,
              plan: plan
                ? {
                    id: plan.id,
                    version: plan.versionNumber,
                    name: plan.projectFile.name,
                    publishedAt: plan.publishedAt,
                  }
                : null,
              lastSeenAt: seen ? new Date(seen).toISOString() : null,
            };
          }),
        })),
      })),
    }));
  }

  /** PDF approuvés du bâtiment, utilisables comme plan. */
  async pdfSources(buildingId: string) {
    const building = await this.building(buildingId);
    const now = new Date();
    return this.prisma.projectFile.findMany({
      where: {
        organizationId: building.organizationId,
        buildingId,
        mimeType: 'application/pdf',
        lifecycleState: 'APPROVED',
        revokedAt: null,
        supersededAt: null,
        sha256: { not: null },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        name: true,
        version: true,
        createdAt: true,
        category: true,
      },
    });
  }

  /** Téléverse un PDF de plan et l'approuve au nom du technicien CORO. */
  async uploadPdf(
    userId: string,
    buildingId: string,
    input: { name?: string; fileBase64?: string },
  ) {
    const building = await this.building(buildingId);
    if (!input.fileBase64) throw new BadRequestException('PDF requis.');
    const raw = input.fileBase64.includes(',')
      ? input.fileBase64.split(',').pop()!
      : input.fileBase64;
    const bytes = Buffer.from(raw, 'base64');
    if (!bytes.length || bytes.length > MAX_PDF_BYTES)
      throw new BadRequestException('PDF vide ou trop lourd (25 Mo maximum).');
    if (!bytes.subarray(0, 5).equals(PDF_MAGIC))
      throw new BadRequestException('Le fichier doit être un PDF.');
    const name = ((input.name ?? '').trim() || 'Plan d’évacuation.pdf').slice(
      0,
      160,
    );
    const id = randomUUID();
    const safeName = name.replace(/[^a-zA-Z0-9.-]/g, '_');
    const storageKey = `tenant-${building.organizationId}/building-files/${buildingId}/${id}/${safeName}`;
    await this.storage.uploadPrivateImmutable(
      bytes,
      storageKey,
      'application/pdf',
    );
    const digest = sha256(bytes);
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const file = await tx.projectFile.create({
        data: {
          id,
          organizationId: building.organizationId,
          buildingId,
          name,
          category: 'plans_evacuation',
          size: bytes.length,
          mimeType: 'application/pdf',
          storageKey,
          url: 'private:project-file',
          version: 1,
          uploadedById: userId,
          visibility: 'shared',
          status: 'valide',
          lifecycleState: 'APPROVED',
          sha256: digest,
          approvedAt: now,
          approvedById: userId,
          effectiveAt: now,
        },
        select: {
          id: true,
          name: true,
          version: true,
          createdAt: true,
          category: true,
        },
      });
      for (const [action, from, to] of [
        ['UPLOADED', null, 'DRAFT'],
        ['APPROVED', 'DRAFT', 'APPROVED'],
      ] as const) {
        await tx.projectFileLifecycleEvent.create({
          data: {
            projectFileId: id,
            organizationId: building.organizationId,
            requestId: `display-technician:${action.toLowerCase()}:${id}`,
            action,
            fromState: from,
            toState: to,
            actorType: 'USER',
            actorId: userId,
            metadata: { sha256: digest, source: 'DISPLAY_TECHNICIAN' },
          },
        });
      }
      await this.audit.record(tx, {
        actorUserId: userId,
        organizationId: building.organizationId,
        action: 'DISPLAY_TECHNICIAN_PDF_APPROVED',
        targetType: 'ProjectFile',
        targetId: id,
        targetLabel: name,
        afterData: { buildingId, sha256: digest },
      });
      return file;
    });
  }

  /** Étapes 1 et 2 : emplacement (créé au besoin), brouillon et rendu de la page du PDF. */
  async start(userId: string, input: TechnicianStartInput) {
    if (!input.buildingId || !input.projectFileId)
      throw new BadRequestException('Bâtiment et PDF requis.');
    const building = await this.building(input.buildingId);
    const organizationId = building.organizationId;
    const actor = this.actorFor(userId, organizationId);
    const pageNumber = Number(input.pageNumber ?? 1);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 100)
      throw new BadRequestException('Page du PDF invalide (1 à 100).');

    let floorId = input.floorId ?? null;
    if (!floorId) {
      const name = (input.newFloorName ?? '').trim();
      if (!name) throw new BadRequestException("Choisissez ou nommez l'étage.");
      const floor = await this.spatial.createFloor(
        organizationId,
        building.id,
        {
          code: `${codeFrom(name, 'ETAGE')}-${randomUUID().slice(0, 4).toUpperCase()}`,
          name: name.slice(0, 120),
        },
        actor,
      );
      floorId = floor.id;
    }

    let locationId = input.locationId ?? null;
    if (!locationId) {
      const label = (input.newLocationLabel ?? '').trim();
      if (!label)
        throw new BadRequestException("Nommez l'emplacement de l'écran.");
      const location = await this.spatial.createLocation(
        organizationId,
        building.id,
        {
          floorId,
          code: `${codeFrom(label, 'ECRAN')}-${randomUUID().slice(0, 4).toUpperCase()}`,
          label: label.slice(0, 160),
          youAreHereX: 0.5,
          youAreHereY: 0.5,
          orientationDegrees: 0,
        },
        actor,
      );
      locationId = location.id;
    }
    const location = await this.prisma.displayLocation.findFirst({
      where: {
        id: locationId,
        organizationId,
        buildingId: building.id,
        status: 'ACTIVE',
      },
    });
    if (!location) throw new NotFoundException('Emplacement introuvable.');
    if (
      location.youAreHereX == null ||
      location.youAreHereY == null ||
      location.orientationDegrees == null
    ) {
      await this.prisma.displayLocation.update({
        where: { id: location.id },
        data: {
          youAreHereX: location.youAreHereX ?? 0.5,
          youAreHereY: location.youAreHereY ?? 0.5,
          orientationDegrees: location.orientationDegrees ?? 0,
          lockVersion: { increment: 1 },
        },
      });
    }

    const source = await this.prisma.projectFile.findFirst({
      where: {
        id: input.projectFileId,
        organizationId,
        buildingId: building.id,
        lifecycleState: 'APPROVED',
      },
      select: { id: true, version: true },
    });
    if (!source)
      throw new NotFoundException('PDF approuvé introuvable pour ce bâtiment.');

    const draft = await this.publications.createDraft(
      organizationId,
      building.id,
      {
        floorId: location.floorId,
        zoneId: location.zoneId ?? undefined,
        locationId: location.id,
        projectFileId: source.id,
        sourceVersion: source.version,
        orientation:
          input.orientation === 'PORTRAIT' ? 'PORTRAIT' : 'LANDSCAPE',
        language: ['FR', 'EN', 'BILINGUAL'].includes(input.language ?? '')
          ? input.language
          : 'FR',
        requestId: randomUUID(),
      } as never,
      actor,
    );
    const job = await this.renderJobs.enqueue(
      organizationId,
      building.id,
      draft.id,
      randomUUID(),
      actor,
      pageNumber,
      300,
    );
    return {
      organizationId,
      buildingId: building.id,
      locationId: location.id,
      publicationId: draft.id,
      jobId: job.id,
      youAreHere: {
        x: location.youAreHereX ?? 0.5,
        y: location.youAreHereY ?? 0.5,
        orientationDegrees: location.orientationDegrees ?? 0,
      },
    };
  }

  async job(
    userId: string,
    buildingId: string,
    publicationId: string,
    jobId: string,
  ) {
    const building = await this.building(buildingId);
    const job = await this.renderJobs.get(
      building.organizationId,
      buildingId,
      jobId,
      this.actorFor(userId, building.organizationId),
    );
    if (job.publicationId !== publicationId)
      throw new NotFoundException('Rendu introuvable.');
    return job;
  }

  private async latestRaster(publicationId: string) {
    const job = await this.prisma.displayPdfRenderJob.findFirst({
      where: {
        publicationId,
        status: 'SUCCEEDED',
        outputStorageKey: { not: null },
      },
      orderBy: { completedAt: 'desc' },
      select: { outputStorageKey: true, outputSha256: true },
    });
    if (!job?.outputStorageKey || !job.outputSha256)
      throw new ConflictException(
        'La page du plan n’est pas encore convertie.',
      );
    const bytes = await this.storage.downloadPrivate(job.outputStorageKey);
    if (sha256(bytes) !== job.outputSha256)
      throw new ConflictException('Intégrité de la page invalide.');
    return bytes;
  }

  /** Image de la page convertie (sans repère), pour placer « Vous êtes ici » d'un clic. */
  async raster(publicationId: string) {
    const bytes = await this.latestRaster(publicationId);
    return { bytes, mimeType: 'image/png', sha256: sha256(bytes) };
  }

  /** Étape 3 : place le repère, régénère le rendu, approuve et publie (auto-approbation du technicien). */
  async finalize(
    userId: string,
    publicationId: string,
    input: TechnicianFinalizeInput,
  ) {
    const x = Number(input.youAreHereX);
    const y = Number(input.youAreHereY);
    const deg = Math.round(Number(input.orientationDegrees ?? 0)) % 360;
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1) || !(deg >= 0 && deg < 360))
      throw new BadRequestException(
        'Placez le repère « Vous êtes ici » sur le plan.',
      );
    const draft = await this.prisma.displayPlanPublication.findUnique({
      where: { id: publicationId },
    });
    if (!draft) throw new NotFoundException('Brouillon introuvable.');
    if (draft.status !== 'DRAFT')
      throw new ConflictException('Ce plan a déjà été publié ou retiré.');
    const actor = this.actorFor(userId, draft.organizationId);

    // 1. Repère de l'emplacement et rendu final à partir de la page convertie.
    const raster = await this.latestRaster(publicationId);
    const rendered = this.renderer.render({
      source: raster,
      mimeType: 'image/png',
      youAreHereX: x,
      youAreHereY: y,
      orientationDegrees: deg,
    });
    const variantSha = sha256(rendered.bytes);
    const variantVersion = draft.variantVersion + 1;
    const variantKey = `tenant-${draft.organizationId}/display-plan-publications/${draft.id}/variant-${variantVersion}-${variantSha}.svg`;
    await this.storage.uploadPrivateImmutable(
      rendered.bytes,
      variantKey,
      rendered.mimeType,
    );
    const requestId = randomUUID();
    const prepared = await this.prisma.$transaction(async (tx) => {
      await tx.displayLocation.update({
        where: { id: draft.locationId },
        data: {
          youAreHereX: x,
          youAreHereY: y,
          orientationDegrees: deg,
          lockVersion: { increment: 1 },
        },
      });
      const changed = await tx.displayPlanPublication.updateMany({
        where: {
          id: draft.id,
          status: 'DRAFT',
          lockVersion: draft.lockVersion,
        },
        data: {
          variantVersion,
          variantStorageKey: variantKey,
          variantSha256: variantSha,
          variantMimeType: rendered.mimeType,
          widthPixels: rendered.width,
          heightPixels: rendered.height,
          renderParameters: {
            profile: 'TABLOID_11X17',
            fit: 'CONTAIN',
            youAreHere: { x, y, orientationDegrees: deg },
            renderer: 'CORO_SVG_OVERLAY_V1',
          },
          lockVersion: { increment: 1 },
        },
      });
      if (changed.count !== 1)
        throw new ConflictException(
          'Brouillon modifié entre-temps : recommencez.',
        );
      await tx.displayPlanPublicationEvent.create({
        data: {
          publicationId: draft.id,
          organizationId: draft.organizationId,
          buildingId: draft.buildingId,
          requestId: `${requestId}:position`,
          action: 'PDF_PREVIEW_GENERATED',
          fromStatus: 'DRAFT',
          toStatus: 'DRAFT',
          actorUserId: userId,
          sourceVersion: draft.sourceVersion,
          sourceSha256: draft.sourceSha256,
          variantVersion,
          variantSha256: variantSha,
          metadata: {
            youAreHere: { x, y, orientationDegrees: deg },
            source: 'DISPLAY_TECHNICIAN',
          },
        },
      });
      return tx.displayPlanPublication.findUniqueOrThrow({
        where: { id: draft.id },
      });
    });

    // 2. Soumission, approbation et publication par le technicien (circuit gouverné, tracé).
    const note =
      (input.note ?? '').trim().slice(0, 500) ||
      'Mise en place par le technicien CORO.';
    const submitted = await this.publications.submit(
      draft.organizationId,
      draft.buildingId,
      draft.id,
      {
        requestId: `${requestId}:submit`,
        expectedLockVersion: prepared.lockVersion,
        reason: note,
      } as never,
      actor,
    );
    const published = await this.publications.approveAndPublish(
      draft.organizationId,
      draft.buildingId,
      draft.id,
      {
        requestId: `${requestId}:approve-publish`,
        expectedLockVersion: submitted.lockVersion,
        reason: note,
        sourceVersion: prepared.sourceVersion,
        sourceSha256: prepared.sourceSha256,
        variantVersion: prepared.variantVersion,
        variantSha256: prepared.variantSha256!,
        profile: PROFILE_FOR(prepared.widthPixels, prepared.heightPixels),
        locationId: prepared.locationId,
        observations: note,
      } as never,
      actor,
    );
    if (input.serviceRequestId)
      await this.requests.completeFromPublication(
        userId,
        input.serviceRequestId,
        published.id,
        draft.locationId,
      );
    const location = await this.prisma.displayLocation.findUnique({
      where: { id: draft.locationId },
      select: { publicDisplayId: true, label: true },
    });
    return {
      publicationId: published.id,
      status: published.status,
      locationId: draft.locationId,
      label: location?.label ?? null,
      url: location?.publicDisplayId
        ? `https://display.getcoro.io/d/${location.publicDisplayId}`
        : null,
    };
  }

  /** Code d'activation de l'écran (usage unique, 15 minutes). */
  async activation(userId: string, locationId: string) {
    const location = await this.prisma.displayLocation.findUnique({
      where: { id: locationId },
      select: { id: true, organizationId: true },
    });
    if (!location) throw new NotFoundException('Emplacement introuvable.');
    return this.web.createActivation(
      location.organizationId,
      locationId,
      this.actorFor(userId, location.organizationId),
      { ttlSeconds: 900 },
    );
  }
}
