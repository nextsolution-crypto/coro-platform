import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Sonde publique de disponibilité (surveillance externe) : répond 200 seulement
 * si l'API et la base répondent. Ne divulgue aucune donnée.
 */
@Controller('public/status')
export class PlatformStatusController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async status() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException({ status: 'degraded' });
    }
    const commit = process.env.CORO_RELEASE_COMMIT?.trim();
    return {
      status: 'ok',
      release:
        commit && /^[0-9a-f]{7,40}$/i.test(commit) ? commit.slice(0, 7) : null,
    };
  }
}
