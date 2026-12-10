import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PopulationAlertType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PopulationService } from './population.service';
import {
  messagesMissing,
  sendMessage,
  sendTitle,
} from './rue-configuration/scenario-messages';

// Envoi rapide Sentinelle Population (déc. 2026).
//
// But : passer de « ALERTER LA POPULATION » à l'envoi en 30 à 45 secondes.
// Le travail de rédaction et d'approbation est fait à froid, pendant la mise
// en service (messages prévalidés du scénario). Pendant l'urgence, une seule
// confirmation enchaîne côté serveur les quatre étapes habituelles :
//   brouillon → prêt → approuvé → liste figée → envoi
// Chaque étape passe par la même méthode que le parcours détaillé (mêmes
// règles, mêmes vérifications) et garde sa propre trace horodatée : la
// preuve est identique, seule l'attente disparaît.
//
// Garde-fous :
// - offert seulement si les messages du scénario sont complets et approuvés ;
// - le texte envoyé est exactement celui approuvé (aucune modification
//   possible en envoi rapide : sinon, parcours détaillé) ;
// - en double contrôle, l'approbation à froid doit venir d'une autre personne
//   que celle qui envoie ;
// - en mode test, le type est « Test », le titre porte la mention TEST et
//   rien n'est envoyé aux citoyens.

export type RapidSendKind = 'ALERT' | 'ALL_CLEAR';

export type RapidSendResult = {
  alertId: string;
  operationalEventId: string | null;
  kind: RapidSendKind;
  deliveryMode: 'SANDBOX' | 'LIVE';
  steps: { key: string; label: string; at: string }[];
  durationMs: number;
};

type Actor = { type: string; id: string };

const TEST_INSTRUCTION_FR = 'Aucune action requise : ceci est un exercice.';
const TEST_INSTRUCTION_EN = 'No action required: this is an exercise.';

@Injectable()
export class PopulationRapidSendService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly population: PopulationService,
  ) {}

  private async context(buildingId: string, organizationId: string, scenarioId: string) {
    const profile = await this.prisma.rueFacilityProfile.findFirst({
      where: { buildingId, building: { organizationId } },
      select: {
        id: true,
        populationProgram: {
          select: { id: true, status: true, deliveryMode: true, governanceMode: true },
        },
      },
    });
    if (!profile) throw new NotFoundException('Profil RUE introuvable');
    const program = profile.populationProgram;
    if (!program || program.status !== 'ACTIVE') {
      throw new BadRequestException('Le programme Sentinelle Population n’est pas actif');
    }
    const scenario = await this.prisma.rueEmergencyScenario.findFirst({
      where: { id: scenarioId, facilityProfileId: profile.id, isActive: true },
    });
    if (!scenario) throw new NotFoundException('Scénario introuvable');
    return { program, scenario };
  }

  async send(
    buildingId: string,
    organizationId: string,
    input: { scenarioId: string; kind: RapidSendKind; clientIntentId?: string },
    actor: Actor,
  ): Promise<RapidSendResult> {
    const started = Date.now();
    const { program, scenario } = await this.context(buildingId, organizationId, input.scenarioId);

    const missing = messagesMissing(scenario);
    if (missing.length || !scenario.messagesApprovedAt || !scenario.messagesApprovedById) {
      throw new BadRequestException(
        missing.length
          ? `Envoi rapide indisponible : à rédiger d’abord ${missing.join(', ')}`
          : 'Envoi rapide indisponible : les messages de ce scénario doivent d’abord être approuvés',
      );
    }

    const prevalidatedBy = {
      type: scenario.messagesApprovedByType as string,
      id: scenario.messagesApprovedById,
    };
    if (
      program.governanceMode === 'DUAL_CONTROL' &&
      prevalidatedBy.type === actor.type &&
      prevalidatedBy.id === actor.id
    ) {
      throw new BadRequestException(
        'Double contrôle : les messages doivent avoir été approuvés par une autre personne que celle qui envoie',
      );
    }

    const sandbox = program.deliveryMode !== 'LIVE';
    const steps: RapidSendResult['steps'] = [];
    const mark = (key: string, label: string) => steps.push({ key, label, at: new Date().toISOString() });

    const active = await this.population.getActiveOperationalEvent(buildingId, organizationId);

    let alertId: string;
    if (input.kind === 'ALERT') {
      if (active) {
        throw new ConflictException(
          'Une alerte est déjà en cours pour ce site : envoyez la fin d’alerte ou une mise à jour',
        );
      }
      const draft = await this.population.createAlertDraft(
        buildingId,
        {
          scenarioId: scenario.id,
          type: sandbox ? ('TEST' as PopulationAlertType) : ('EMERGENCY' as PopulationAlertType),
          targetingMode: 'GLOBAL' as any,
          // La confirmation unique de l'écran d'envoi rapide vaut confirmation du périmètre affiché.
          targetingConfirmed: true,
          titleFR: sendTitle(scenario.alertTitleFR!, sandbox, 'FR'),
          titleEN: scenario.alertTitleEN ? sendTitle(scenario.alertTitleEN, sandbox, 'EN') : undefined,
          messageFR: sendMessage(scenario.alertMessageFR!, sandbox, 'FR'),
          messageEN: scenario.alertMessageEN ? sendMessage(scenario.alertMessageEN, sandbox, 'EN') : undefined,
          instructionFR: sandbox ? TEST_INSTRUCTION_FR : scenario.publicInstructionFR ?? undefined,
          instructionEN: sandbox ? TEST_INSTRUCTION_EN : scenario.publicInstructionEN ?? undefined,
        } as any,
        actor,
      );
      alertId = (draft as any).id;
    } else {
      if (!active) throw new BadRequestException('Aucune alerte en cours : rien à terminer');
      const alerts = [...((active as any).alerts ?? [])] as Array<{
        id: string;
        type: string;
        status: string;
        cycleSequence: number | null;
      }>;
      const source = alerts
        .filter(
          (a) =>
            a.type !== 'ALL_CLEAR' &&
            (a.status === 'ACTIVE' || a.status === 'ENDED'),
        )
        .sort((a, b) => (b.cycleSequence ?? 0) - (a.cycleSequence ?? 0))[0];
      if (!source) throw new BadRequestException('Aucune alerte diffusée dans l’événement en cours');
      if (alerts.some((a) => a.type === 'ALL_CLEAR' && a.status !== 'CANCELLED' && a.status !== 'DRAFT')) {
        throw new ConflictException('La fin d’alerte est déjà en cours d’envoi ou envoyée');
      }
      const draft = await this.population.createOperationalFollowUpDraft(
        buildingId,
        organizationId,
        (active as any).id,
        source.id,
        'ALL_CLEAR' as PopulationAlertType,
        {
          clientIntentId: input.clientIntentId,
          titleFR: sendTitle(scenario.allClearTitleFR!, sandbox, 'FR'),
          titleEN: scenario.allClearTitleEN ? sendTitle(scenario.allClearTitleEN, sandbox, 'EN') : undefined,
          messageFR: sendMessage(scenario.allClearMessageFR!, sandbox, 'FR'),
          messageEN: scenario.allClearMessageEN ? sendMessage(scenario.allClearMessageEN, sandbox, 'EN') : undefined,
        },
        actor,
      );
      alertId = (draft as any).id;
    }
    mark('DRAFT', 'Alerte créée à partir des messages approuvés');

    await this.markRapid(alertId, {
      messagesApprovedAt: scenario.messagesApprovedAt.toISOString(),
      messagesApprovedByType: prevalidatedBy.type,
      messagesApprovedById: prevalidatedBy.id,
    });

    try {
      await this.population.markAlertDraftReady(buildingId, alertId, actor);
      mark('READY', 'Contenu verrouillé');
      await this.population.approveAlert(buildingId, alertId, actor, { prevalidatedBy });
      mark('APPROVED', 'Approbation enregistrée');
      await this.population.freezeAlertRecipients(buildingId, alertId, actor);
      mark('FROZEN', 'Liste des destinataires figée');
      await this.population.sendAlert(buildingId, alertId, actor);
      mark('SENT', sandbox ? 'Envoi simulé (mode test)' : 'Envoi lancé');
    } catch (error) {
      // L'alerte reste à l'étape atteinte : le parcours détaillé la reprend.
      const reason = error instanceof Error ? error.message : 'erreur inconnue';
      throw new BadRequestException({
        message: `Envoi rapide interrompu après « ${steps[steps.length - 1]?.label ?? 'création'} » : ${reason}. Reprenez l’alerte dans le parcours détaillé.`,
        alertId,
        steps,
      });
    }

    const view = await this.prisma.populationAlert.findUnique({
      where: { id: alertId },
      select: { operationalEventId: true },
    });
    return {
      alertId,
      operationalEventId: view?.operationalEventId ?? null,
      kind: input.kind,
      deliveryMode: sandbox ? 'SANDBOX' : 'LIVE',
      steps,
      durationMs: Date.now() - started,
    };
  }

  /** Inscrit dans le contexte de l'alerte qu'elle part en envoi rapide, avec l'approbation à froid. */
  private async markRapid(alertId: string, rapid: Record<string, string>) {
    const alert = await this.prisma.populationAlert.findUnique({
      where: { id: alertId },
      select: { contextSnapshot: true },
    });
    const context =
      alert?.contextSnapshot && typeof alert.contextSnapshot === 'object' && !Array.isArray(alert.contextSnapshot)
        ? (alert.contextSnapshot as Record<string, unknown>)
        : {};
    await this.prisma.populationAlert.update({
      where: { id: alertId },
      data: { contextSnapshot: { ...context, rapidSend: { ...rapid, mode: 'PREVALIDATED_MESSAGES' } } as any },
    });
  }
}
