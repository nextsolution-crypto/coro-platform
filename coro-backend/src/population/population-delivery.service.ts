import { acquireDeliverySlot } from './delivery-rate-limiter';
import { Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DemoCommunicationChannel } from '@prisma/client';
import {
  DemoCommunicationPolicyService,
  isSentinelleDemoEmailCandidate,
} from '../demo-environment/demo-communication-policy.service';
import {
  POPULATION_EMAIL_TIMEOUT_DEFAULT_MS,
  POPULATION_EMAIL_TIMEOUT_MAX_MS,
} from './population-delivery.constants';
import {
  controlledPopulationCampaignPinned,
  POPULATION_CONTROLLED_LIVE_TEST_OPERATION,
  POPULATION_CONTROLLED_LIVE_TEST_SMS_SENDER_E164,
} from './population-controlled-live-test.constants';
import { SMS_UNBILLED_OPERATIONS, SmsUsageLedger, type SmsUsageContext } from '../sms-billing/sms-usage-ledger';

export type PopulationProviderResult = {
  provider: 'BREVO' | 'DEMO_SIMULATED';
  providerMessageId: string | null;
};

export type PopulationProviderOutcome =
  | 'NON_RETRYABLE'
  | 'RETRYABLE_CONFIRMED'
  | 'OUTCOME_UNKNOWN';

export type PopulationControlledTransportContext = {
  programId: string;
  alertId: string;
  deliveryId: string;
};

function classifyProviderCode(code: string): PopulationProviderOutcome {
  if (code === 'BREVO_NETWORK_ERROR' || code === 'BREVO_TIMEOUT') {
    return 'OUTCOME_UNKNOWN';
  }
  const status = Number(code.replace('BREVO_HTTP_', ''));
  if (status === 429) return 'RETRYABLE_CONFIRMED';
  if (status >= 500) return 'OUTCOME_UNKNOWN';
  return 'NON_RETRYABLE';
}

export class PopulationProviderError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly outcome: PopulationProviderOutcome = classifyProviderCode(
      code,
    ),
  ) {
    super(message);
    this.name = 'PopulationProviderError';
  }
}

@Injectable()
export class PopulationDeliveryService {
  constructor(
    @Optional()
    private readonly demoCommunicationPolicy?: DemoCommunicationPolicyService,
  ) {}

  private assertControlledProviderAuthority(input: {
    operation: string;
    organizationId?: string;
    controlledPopulationContext?: PopulationControlledTransportContext;
  }) {
    if (input.operation !== POPULATION_CONTROLLED_LIVE_TEST_OPERATION) return;
    const scope = input.controlledPopulationContext;
    if (
      !this.demoCommunicationPolicy ||
      !input.organizationId ||
      !scope ||
      process.env.POPULATION_CONTROLLED_LIVE_TEST_ENABLED !== 'true' ||
      process.env.POPULATION_CONTROLLED_LIVE_TEST_STOP !== 'false' ||
      !controlledPopulationCampaignPinned(process.env, {
        organizationId: input.organizationId,
        programId: scope.programId,
        alertId: scope.alertId,
      })
    )
      throw new PopulationProviderError(
        'CONTROLLED_TEST_PROVIDER_AUTHORITY_INVALID',
        'Autorisation du transport contrôlé indisponible',
        'NON_RETRYABLE',
      );
  }

  private async evaluateDemo(input: {
    organizationId?: string;
    channel: DemoCommunicationChannel;
    operation: string;
    recipient: string;
    payload: unknown;
    idempotencyKey?: string;
    controlledPopulationContext?: PopulationControlledTransportContext;
    populationOtpProgramId?: string;
  }): Promise<PopulationProviderResult | null> {
    this.assertControlledProviderAuthority(input);
    if (!input.organizationId) return null;
    if (!this.demoCommunicationPolicy) {
      if (process.env.NODE_ENV === 'production') {
        throw new PopulationProviderError(
          'DEMO_COMMUNICATION_POLICY_REQUIRED',
          'Politique de communication Démo indisponible',
          'NON_RETRYABLE',
        );
      }
      return null;
    }
    const decision = await this.demoCommunicationPolicy.evaluate({
      organizationId: input.organizationId,
      channel: input.channel,
      operation: input.operation,
      recipient: input.recipient,
      payload: input.payload,
      idempotencyKey: input.idempotencyKey,
      controlledPopulationContext: input.controlledPopulationContext,
      populationOtpProgramId: input.populationOtpProgramId,
    });
    if (decision.disposition === 'LIVE') return null;
    if (
      decision.disposition === 'BLOCKED' ||
      input.operation === POPULATION_CONTROLLED_LIVE_TEST_OPERATION
    ) {
      throw new PopulationProviderError(
        'DEMO_COMMUNICATION_BLOCKED',
        'Communication externe bloquée pour cet environnement',
        'NON_RETRYABLE',
      );
    }
    return {
      provider: 'DEMO_SIMULATED',
      providerMessageId: `demo-simulated:${decision.eventId}`,
    };
  }

  private getEmailTimeoutMs(): number {
    const configured = process.env.POPULATION_EMAIL_TIMEOUT_MS?.trim();
    if (!configured) return POPULATION_EMAIL_TIMEOUT_DEFAULT_MS;
    const timeout = Number(configured);
    if (
      !Number.isInteger(timeout) ||
      timeout <= 0 ||
      timeout > POPULATION_EMAIL_TIMEOUT_MAX_MS
    ) {
      throw new PopulationProviderError(
        'EMAIL_TIMEOUT_INVALID',
        'La configuration du délai courriel est invalide',
        'NON_RETRYABLE',
      );
    }
    return timeout;
  }

  private getApiKey(): string {
    const apiKey = process.env.BREVO_API_KEY;

    if (!apiKey) {
      throw new PopulationProviderError(
        'BREVO_NOT_CONFIGURED',
        'Le fournisseur de communication n’est pas configuré',
      );
    }

    return apiKey;
  }

  private sanitizeProviderError(value: unknown): string {
    if (typeof value !== 'string') {
      return 'Erreur du fournisseur de communication';
    }

    /*
     * Ne jamais conserver dans PopulationAlertDelivery
     * une réponse fournisseur arbitrairement longue.
     */
    return value.replace(/\s+/g, ' ').trim().slice(0, 500);
  }

  private async readProviderResponse(response: Response): Promise<any> {
    const text = await response.text();

    if (!text) {
      return null;
    }

    try {
      return JSON.parse(text);
    } catch {
      return {
        message: this.sanitizeProviderError(text),
      };
    }
  }

  async sendSms(
    destination: string,
    message: string,
    organizationId?: string,
    operation = 'POPULATION_SMS',
    idempotencyKey?: string,
    controlledPopulationContext?: PopulationControlledTransportContext,
    populationOtpProgramId?: string,
    usageContext?: SmsUsageContext,
  ): Promise<PopulationProviderResult> {
    const simulated = await this.evaluateDemo({
      organizationId,
      channel: DemoCommunicationChannel.SMS,
      operation,
      recipient: destination,
      payload: { message },
      idempotencyKey,
      controlledPopulationContext,
      populationOtpProgramId,
    });
    if (simulated) return simulated;
    const apiKey = this.getApiKey();
    const sender = process.env.BREVO_SMS_SENDER?.trim();

    if (
      operation === POPULATION_CONTROLLED_LIVE_TEST_OPERATION &&
      sender !== POPULATION_CONTROLLED_LIVE_TEST_SMS_SENDER_E164
    ) {
      throw new PopulationProviderError(
        'CONTROLLED_TEST_SMS_SENDER_INVALID',
        'L’expéditeur SMS approuvé du test contrôlé est indisponible',
        'NON_RETRYABLE',
      );
    }

    this.assertControlledProviderAuthority({
      operation,
      organizationId,
      controlledPopulationContext,
    });
    let response: Response;

    // Juste sous le plafond de l'API SMS de Brevo (requêtes par seconde).
    await acquireDeliverySlot('SMS');
    try {
      response = await fetch('https://api.brevo.com/v3/transactionalSMS/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': apiKey,
        },
        body: JSON.stringify({
          sender: sender || 'CORO',
          recipient: destination,
          content: message,
          type: 'transactional',
          ...(idempotencyKey ? { tag: idempotencyKey } : {}),
        }),
      });
    } catch {
      throw new PopulationProviderError(
        'BREVO_NETWORK_ERROR',
        'Le fournisseur SMS est temporairement inaccessible',
        operation === POPULATION_CONTROLLED_LIVE_TEST_OPERATION
          ? 'OUTCOME_UNKNOWN'
          : 'NON_RETRYABLE',
      );
    }

    const body = await this.readProviderResponse(response);

    if (!response.ok) {
      const providerMessage =
        body?.message || body?.error || `HTTP ${response.status}`;

      throw new PopulationProviderError(
        `BREVO_HTTP_${response.status}`,
        this.sanitizeProviderError(String(providerMessage)),
        // 429 = Brevo a refusé la requête (trop rapide) : rien n'est parti,
        // on peut réessayer sans risque de doublon. Auparavant classé
        // « échec définitif » : un gros envoi perdait des SMS.
        response.status === 429
          ? 'RETRYABLE_CONFIRMED'
          : operation === POPULATION_CONTROLLED_LIVE_TEST_OPERATION &&
              response.status >= 500
            ? 'OUTCOME_UNKNOWN'
            : 'NON_RETRYABLE',
      );
    }

    const messageId = body?.messageId ?? body?.message_id ?? body?.id ?? null;
    if (
      operation === POPULATION_CONTROLLED_LIVE_TEST_OPERATION &&
      messageId === null
    ) {
      throw new PopulationProviderError(
        'BREVO_MESSAGE_ID_MISSING',
        'Le résultat du SMS contrôlé doit être réconcilié',
        'OUTCOME_UNKNOWN',
      );
    }

    if (!SMS_UNBILLED_OPERATIONS.has(operation))
      SmsUsageLedger.record({
        organizationId,
        operation,
        content: message,
        providerBody: body,
        context: usageContext,
      });

    return {
      provider: 'BREVO',
      providerMessageId: messageId === null ? null : String(messageId),
    };
  }

  async sendEmail(data: {
    destination: string;
    subject: string;
    html: string;
    providerIdempotencyKey?: string;
    organizationId?: string;
    operation?: string;
    controlledPopulationContext?: PopulationControlledTransportContext;
    populationOtpProgramId?: string;
  }): Promise<PopulationProviderResult> {
    const simulated = await this.evaluateDemo({
      organizationId: data.organizationId,
      channel: DemoCommunicationChannel.EMAIL,
      operation: data.operation ?? 'POPULATION_EMAIL',
      recipient: data.destination,
      payload: { subject: data.subject },
      idempotencyKey: data.providerIdempotencyKey,
      controlledPopulationContext: data.controlledPopulationContext,
      populationOtpProgramId: data.populationOtpProgramId,
    });
    if (simulated) return simulated;
    const apiKey = this.getApiKey();
    const timeoutMs = this.getEmailTimeoutMs();
    const requestBody = JSON.stringify({
      sender: {
        name: 'CORO Sentinelle',
        email: process.env.BREVO_SENDER_EMAIL || 'info@getcoro.io',
      },
      to: [
        {
          email: data.destination,
        },
      ],
      subject:
        data.organizationId &&
        isSentinelleDemoEmailCandidate({
          organizationId: data.organizationId,
          channel: DemoCommunicationChannel.EMAIL,
          recipient: data.destination,
          operation: data.operation ?? 'POPULATION_EMAIL',
        })
          ? `[DÉMO CORO] ${data.subject}`
          : data.subject,
      htmlContent: data.html,
      headers: {
        idempotencyKey: data.providerIdempotencyKey ?? randomUUID(),
        ...(data.providerIdempotencyKey
          ? {
              'X-Mailin-custom': `coro-population=${data.providerIdempotencyKey}`,
            }
          : {}),
      },
    });
    this.assertControlledProviderAuthority({
      operation: data.operation ?? 'POPULATION_EMAIL',
      organizationId: data.organizationId,
      controlledPopulationContext: data.controlledPopulationContext,
    });
    // Juste sous le plafond de l'API courriel de Brevo (requêtes par seconde).
    await acquireDeliverySlot('EMAIL');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    let body: any;

    try {
      response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': apiKey,
        },
        body: requestBody,
        signal: controller.signal,
      });
      body = await this.readProviderResponse(response);
    } catch {
      throw new PopulationProviderError(
        controller.signal.aborted ? 'BREVO_TIMEOUT' : 'BREVO_NETWORK_ERROR',
        controller.signal.aborted
          ? 'Le délai de réponse du fournisseur courriel est dépassé'
          : 'Le résultat de la tentative courriel est inconnu',
        'OUTCOME_UNKNOWN',
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      const providerMessage =
        body?.message || body?.error || `HTTP ${response.status}`;

      throw new PopulationProviderError(
        `BREVO_HTTP_${response.status}`,
        this.sanitizeProviderError(String(providerMessage)),
      );
    }

    const messageId = body?.messageId ?? body?.message_id ?? body?.id ?? null;

    if (messageId === null) {
      throw new PopulationProviderError(
        'BREVO_MESSAGE_ID_MISSING',
        'Le fournisseur a répondu sans identifiant de message',
        'OUTCOME_UNKNOWN',
      );
    }

    return {
      provider: 'BREVO',
      providerMessageId: String(messageId),
    };
  }
}
