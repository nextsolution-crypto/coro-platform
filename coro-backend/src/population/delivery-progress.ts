// Suivi d'un envoi Population en direct (déc. 2026).
//
// Pendant une urgence, le responsable doit voir où en est l'envoi : combien
// de SMS et de courriels sont partis, combien l'opérateur a confirmé
// livrés, à quelle vitesse ça part et quand ce sera fini. Calcul pur à
// partir de comptes groupés (jamais la liste des destinataires : léger à
// rafraîchir toutes les 3 s, même pour 50 000 personnes).

export type ChannelKey = 'SMS' | 'EMAIL';

export type GroupCount = { channel: string; status: string; count: number };

export type ChannelProgress = {
  channel: ChannelKey;
  /** Messages à envoyer réellement (hors « non envoyés » du mode test ou des suppressions). */
  total: number;
  /** Partis chez le fournisseur (envoyés + livrés). */
  sent: number;
  /** Confirmés livrés par l'opérateur ou la boîte de réception. */
  delivered: number;
  failed: number;
  /** En file ou en cours d'envoi. */
  waiting: number;
  /** Non envoyés : mode test, désinscrits, destinations retirées. */
  suppressed: number;
  /** Vitesse mesurée sur la fenêtre récente (messages par seconde). */
  ratePerSecond: number;
  /** Temps restant estimé (s) ; null si inconnu (rien n'est encore parti). */
  etaSeconds: number | null;
  done: boolean;
  /** Durée entre le lancement et le dernier envoi (s), une fois terminé. */
  durationSeconds: number | null;
};

export const PROGRESS_WINDOW_SECONDS = 30;

export function channelProgress(input: {
  channel: ChannelKey;
  groups: GroupCount[];
  sentInWindow: number;
  windowSeconds?: number;
  startedAt: Date | null;
  lastSentAt: Date | null;
  now?: Date;
}): ChannelProgress {
  const count = (statuses: string[]) =>
    input.groups
      .filter((g) => g.channel === input.channel && statuses.includes(g.status))
      .reduce((n, g) => n + g.count, 0);

  const sentOnly = count(['SENT']);
  const delivered = count(['DELIVERED']);
  const failed = count(['FAILED', 'CANCELLED']);
  const waiting = count(['QUEUED', 'SENDING']);
  const suppressed = count(['SUPPRESSED']);
  const sent = sentOnly + delivered;
  const total = sent + failed + waiting;
  const done = waiting === 0;

  // Vitesse : messages partis pendant la fenêtre récente. Au tout début de
  // l'envoi, la fenêtre est plus courte que 30 s : on divise par le temps
  // réellement écoulé pour ne pas sous-estimer.
  const now = input.now ?? new Date();
  const window = input.windowSeconds ?? PROGRESS_WINDOW_SECONDS;
  const elapsed = input.startedAt
    ? Math.max(1, (now.getTime() - input.startedAt.getTime()) / 1000)
    : window;
  const ratePerSecond = input.sentInWindow / Math.min(window, elapsed);

  return {
    channel: input.channel,
    total,
    sent,
    delivered,
    failed,
    waiting,
    suppressed,
    ratePerSecond: Math.round(ratePerSecond * 10) / 10,
    etaSeconds: done
      ? 0
      : ratePerSecond > 0
        ? Math.ceil(waiting / ratePerSecond)
        : null,
    done,
    durationSeconds:
      done && input.startedAt && input.lastSentAt
        ? Math.max(
            0,
            Math.round(
              (input.lastSentAt.getTime() - input.startedAt.getTime()) / 1000,
            ),
          )
        : null,
  };
}
