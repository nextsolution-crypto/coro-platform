import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export type AuditAction =
  | 'GENERATE'
  | 'EDIT_SECTION'
  | 'EXPORT'
  | 'STATUS_CHANGE'
  | 'VERSION_SAVE'
  | 'VERSION_RESTORE'
  | 'VERSION_DELETE'
  | 'PROCEDURE_TOGGLE'
  | 'PROCEDURE_EDIT'
  | 'TEMPLATE_CREATE'
  | 'LOGIN'
  | 'OWNER_CHANGE'
  | 'ADVISOR_DEPARTURE_PLANNED'
  | 'ADVISOR_DEPARTURE_CANCELLED'
  | 'ADVISOR_REASSIGNED'
  | 'PROJECT_DUPLICATED'
  | 'CUSTOM_SECTION_CREATE'
  | 'CUSTOM_SECTION_EDIT'
  | 'CUSTOM_SECTION_MOVE'
  | 'CUSTOM_SECTION_DELETE'
  | 'CUSTOM_SECTION_TEMPLATE_CREATE';

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  async log(data: {
    action: AuditAction;
    entityType: string;
    entityId: string;
    projectId?: string;
    description: string;
    metadata?: Prisma.InputJsonValue;
    userId: string;
    organizationId: string;
  }) {
    try {
      await this.prisma.auditLog.create({ data });
    } catch (err) {
      // Ne jamais bloquer le flux principal si l'audit échoue
      console.error('Audit log error:', err);
    }
  }

  async findByProject(projectId: string, organizationId: string) {
    return this.prisma.auditLog.findMany({
      where: { projectId, organizationId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        user: { select: { firstName: true, lastName: true, email: true } },
      },
    });
  }

  async findByOrganization(organizationId: string) {
    return this.prisma.auditLog.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        user: { select: { firstName: true, lastName: true, email: true } },
      },
    });
  }
}
