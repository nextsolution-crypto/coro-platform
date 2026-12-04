import { BadRequestException } from '@nestjs/common';

/** Rappels aux administrateurs : 14, 7, 1 jour avant, puis le jour même. */
export const REMINDER_STAGES = [14, 7, 1, 0];

/** « AAAA-MM-JJ » → date UTC à minuit (colonne DATE). */
export function parseLastDay(value: unknown): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException('Date de départ invalide (AAAA-MM-JJ)');
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException('Date de départ invalide (AAAA-MM-JJ)');
  }
  return date;
}

/** Date du jour à Montréal, en « AAAA-MM-JJ ». */
export function todayInMontreal(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(now);
}

/** Jours entre aujourd'hui (Montréal) et le dernier jour. Négatif si passé. */
export function daysUntil(lastDay: Date, now = new Date()): number {
  const today = Date.parse(`${todayInMontreal(now)}T00:00:00.000Z`);
  return Math.round((lastDay.getTime() - today) / 86_400_000);
}

/** Étape de rappel due selon le nombre de jours restants, ou null si trop tôt. */
export function reminderStageFor(daysLeft: number): number | null {
  if (daysLeft > 14) return null;
  if (daysLeft <= 0) return 0;
  if (daysLeft <= 1) return 1;
  if (daysLeft <= 7) return 7;
  return 14;
}

/**
 * Instant à partir duquel le conseiller n'est plus disponible : le lendemain de son
 * dernier jour, à minuit heure de l'Est (approximation de 5 h UTC).
 */
export function unavailableFrom(lastDay: Date): Date {
  return new Date(lastDay.getTime() + 86_400_000 + 5 * 3_600_000);
}
