import { Global, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PlatformMonitor } from './platform-monitor';
import { PlatformStatusController } from './platform-status.controller';

/** Branche le suivi de la plateforme sur la base au démarrage de l'application. */
@Global()
@Module({ controllers: [PlatformStatusController] })
export class PlatformMonitorModule implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    PlatformMonitor.attach(this.prisma);
  }

  onModuleDestroy() {
    PlatformMonitor.detach();
  }
}
