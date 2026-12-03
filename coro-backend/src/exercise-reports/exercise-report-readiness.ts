import { isFindingCategory } from '../preparedness/finding-categories';

/**
 * Ce qui manque à un rapport d'exercice pour être soumis à la révision.
 * Ces informations alimentent les bilans annuels (temps, occupants, cote,
 * lacunes classées) : sans elles, un bilan reste du travail fait à la main.
 */
export function missingForSubmission(report: {
  type?: string | null;
  occurredAt?: Date | string | null;
  globalRating?: string | null;
  occupantCount?: number | null;
  occupantCountNote?: string | null;
  evacuationSeconds?: number | null;
  findings?: Array<{ type: string; category?: string | null; title?: string | null; key?: string }>;
}): string[] {
  const missing: string[] = [];
  if (!report.occurredAt) missing.push('la date et l’heure de l’exercice');
  if (!report.globalRating?.trim()) missing.push('la cote globale');
  if (report.type === 'EVACUATION') {
    if (report.evacuationSeconds == null) missing.push('le temps d’évacuation');
    if (report.occupantCount == null && !report.occupantCountNote?.trim())
      missing.push('le nombre d’occupants évacués (ou une estimation)');
  }
  const unclassified = (report.findings ?? []).filter(
    (f) => f.type === 'GAP' && !isFindingCategory(f.category),
  ).length;
  if (unclassified)
    missing.push(
      unclassified === 1
        ? 'la catégorie d’une lacune'
        : `la catégorie de ${unclassified} lacunes`,
    );
  return missing;
}
