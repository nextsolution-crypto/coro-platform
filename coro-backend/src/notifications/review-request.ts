import { NotificationsService } from './notifications.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Avise les collègues (conseillers actifs de l'organisation, sauf le producteur)
 * qu'un document attend leur révision. Best effort : un échec n'empêche jamais
 * la soumission.
 */
export async function notifyReviewers(
  prisma: PrismaService,
  notifications: NotificationsService,
  input: { organizationId: string; producerId: string; type: string; title: string; message: string; link: string; projectId?: string },
) {
  const users = await prisma.user.findMany({
    where: {
      organizationId: input.organizationId,
      isActive: true,
      role: { in: ['OPERATOR', 'ADMIN'] },
      id: { not: input.producerId },
    },
    select: { id: true },
    take: 200,
  });
  await Promise.allSettled(
    users.map((u) =>
      notifications.create({
        userId: u.id,
        organizationId: input.organizationId,
        type: input.type,
        title: input.title,
        message: input.message,
        link: input.link,
        ...(input.projectId ? { projectId: input.projectId } : {}),
      }),
    ),
  );
  return users.length;
}
