import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const CHANGELOG_AUDIENCES = ['ADVISORS', 'CLIENTS', 'ALL'] as const;
export const CHANGELOG_KINDS = ['NEW', 'IMPROVED', 'FIXED'] as const;

export interface ChangelogInput {
  title?: string;
  description?: string;
  entryDate?: string;
  audience?: string;
  kind?: string;
  notify?: boolean;
}

const FEED_SELECT = { id: true, title: true, description: true, entryDate: true, kind: true, audience: true } as const;

@Injectable()
export class ChangelogService {
  constructor(private prisma: PrismaService) {}

  async findAll() {
    return this.prisma.changelogEntry.findMany({ orderBy: { entryDate: 'desc' } });
  }

  /** Nouveautés publiées (date atteinte) pour un public : conseillers ou clients. */
  async feed(audience: 'ADVISORS' | 'CLIENTS', take = 100) {
    return this.prisma.changelogEntry.findMany({
      where: { audience: { in: [audience, 'ALL'] }, entryDate: { lte: new Date() } },
      orderBy: { entryDate: 'desc' },
      take,
      select: FEED_SELECT,
    });
  }

  private validate(data: ChangelogInput, partial: boolean) {
    const title = data.title?.trim();
    const description = data.description?.trim();
    if (!partial || data.title !== undefined) {
      if (!title || title.length > 160) throw new BadRequestException('Titre obligatoire (160 caractères au plus).');
    }
    if (!partial || data.description !== undefined) {
      if (!description || description.length > 4000) throw new BadRequestException('Description obligatoire (4000 caractères au plus).');
    }
    if (data.audience !== undefined && !CHANGELOG_AUDIENCES.includes(data.audience as any)) {
      throw new BadRequestException('Public invalide.');
    }
    if (data.kind !== undefined && !CHANGELOG_KINDS.includes(data.kind as any)) {
      throw new BadRequestException('Type invalide.');
    }
    if (data.entryDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(data.entryDate)) {
      throw new BadRequestException('Date invalide.');
    }
    return { title, description };
  }

  async create(data: ChangelogInput) {
    const { title, description } = this.validate(data, false);
    const entry = await this.prisma.changelogEntry.create({
      data: {
        title: title!,
        description: description!,
        audience: data.audience || 'ADVISORS',
        kind: data.kind || 'NEW',
        entryDate: data.entryDate ? new Date(data.entryDate + 'T12:00:00') : new Date(),
      },
    });
    const notified = data.notify ? await this.notifyAdvisors(entry) : 0;
    return { ...entry, notified };
  }

  async update(id: string, data: ChangelogInput) {
    const current = await this.prisma.changelogEntry.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Entrée introuvable');
    const { title, description } = this.validate(data, true);
    const entry = await this.prisma.changelogEntry.update({
      where: { id },
      data: {
        ...(title !== undefined ? { title } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(data.audience !== undefined ? { audience: data.audience } : {}),
        ...(data.kind !== undefined ? { kind: data.kind } : {}),
        ...(data.entryDate !== undefined ? { entryDate: new Date(data.entryDate + 'T12:00:00') } : {}),
      },
    });
    const notified = data.notify ? await this.notifyAdvisors(entry) : 0;
    return { ...entry, notified };
  }

  async remove(id: string) {
    const current = await this.prisma.changelogEntry.findUnique({ where: { id }, select: { id: true } });
    if (!current) throw new NotFoundException('Entrée introuvable');
    return this.prisma.changelogEntry.delete({ where: { id } });
  }

  /**
   * Cloche de l'app conseiller : une notification par utilisateur actif des organisations actives,
   * une seule fois par nouveauté. Les clients la voient dans les notifications du portail (calculées).
   */
  private async notifyAdvisors(entry: { id: string; title: string; audience: string; notifiedAt: Date | null; entryDate: Date }) {
    if (entry.notifiedAt || entry.audience === 'CLIENTS' || entry.entryDate.getTime() > Date.now()) return 0;
    const users = await this.prisma.user.findMany({
      where: { isActive: true, organization: { isActive: true } },
      select: { id: true, organizationId: true },
    });
    if (users.length) {
      await this.prisma.notification.createMany({
        data: users.map((u) => ({
          userId: u.id,
          organizationId: u.organizationId,
          type: 'PLATFORM_NEWS',
          title: 'Nouveauté CORO',
          message: entry.title,
          link: '/nouveautes',
        })),
      });
    }
    await this.prisma.changelogEntry.update({ where: { id: entry.id }, data: { notifiedAt: new Date() } });
    return users.length;
  }
}
