import { DISPERSION_REQUIRED_FIELDS } from '../population.service';
import { messagesMissing } from './scenario-messages';

// Mise en service de Sentinelle Population (déc. 2026) : une seule liste,
// dans l'ordre, qui dit au client où il en est et quoi faire ensuite.
// Les règles reprennent exactement celles du serveur (approbation d'une zone,
// activation du programme, envoi réel) : l'écran ne peut pas dire « prêt »
// quand le serveur refuserait.

export type StepStatus = 'DONE' | 'TODO' | 'BLOCKED';
export type StepAction =
  | 'SITE_DATA' // page « Données RUE du site »
  | 'SCENARIO_REVIEW' // fiche du scénario (dispersion, revue, approbation)
  | 'PROGRAM_SETTINGS' // configuration du programme
  | 'SHARE_REGISTRATION' // lien et QR d'inscription
  | 'TEST_ALERT' // préparer une alerte de test
  | 'DOCUMENTS' // dossier du bâtiment (approbation du document source)
  | 'MESSAGES'; // messages prévalidés du scénario (envoi rapide)

export type SetupStep = {
  key: string;
  title: string;
  why: string;
  status: StepStatus;
  required: boolean;
  todo: string[];
  action: StepAction;
  actionLabel: string;
  scenarioId?: string;
};

export type SetupSummary = {
  state: 'NOT_STARTED' | 'IN_PROGRESS' | 'READY_TEST' | 'READY_LIVE' | 'SUSPENDED';
  headline: string;
  detail: string;
  done: number;
  total: number;
  deliveryMode: 'SANDBOX' | 'LIVE' | null;
  nextStepKey: string | null;
  steps: SetupStep[];
};

type Zone = {
  code: string;
  nameFR: string;
  purpose: string;
  maxDistanceKm: number | null;
  geometry: unknown;
  protectiveAction: string | null;
  instructionFR: string | null;
  validatedAt: Date | null;
  approvedForAlerting: boolean;
};
type Scenario = Record<string, any> & {
  id: string;
  nameFR: string;
  validatedAt: Date | null;
  defaultProtectiveAction: string | null;
  publicInstructionFR: string | null;
  dispersionReviewedAt: Date | null;
  messagesApprovedAt?: Date | null;
  dispersionSourceFile: null | {
    visibility: string;
    status: string;
    lifecycleState: string | null;
    revokedAt: Date | null;
    expiresAt: Date | null;
    supersededEffectiveAt: Date | null;
  };
  impactZones: Zone[];
};

export type SetupSnapshot = {
  hasGps: boolean;
  profile: null | {
    assessmentStatus: string;
    substances: { validatedAt: Date | null }[];
    scenarios: Scenario[];
    sensitiveAssets: { name: string; hasGps: boolean }[];
    authorities: number;
  };
  program: null | {
    status: string;
    deliveryMode: 'SANDBOX' | 'LIVE';
    nameFR: string | null;
    smsEnabled: boolean;
    emailEnabled: boolean;
    privacyTextFR: string | null;
    consentTextFR: string | null;
    consentVersion: string | null;
    registrationEnabled: boolean;
  };
  activeSubscribers: number;
  testAlertsSent: number;
  now?: Date;
};

const FIELD_LABELS: Record<string, string> = {
  dispersionSourceFileId: 'document source de l’étude',
  dispersionModelName: 'modèle de dispersion',
  dispersionStudyTitle: 'titre de l’étude',
  dispersionStudyReference: 'référence de l’étude',
  dispersionStudyDate: 'date de l’étude',
  toxicEndpointName: 'seuil retenu (AEGL-2, ERPG-2…)',
  toxicEndpointConcentrationPpm: 'concentration du seuil (ppm)',
  toxicEndpointAveragingTimeSeconds: 'durée d’exposition',
  windSpeedMetersPerSecond: 'vitesse du vent',
  atmosphericStabilityClass: 'classe de stabilité',
  releaseDurationSeconds: 'durée du rejet',
  receptorHeightMeters: 'hauteur du récepteur',
  dispersionAssumptions: 'hypothèses',
  dispersionLimitations: 'limites',
};

const blank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && !v.trim());

/** Zone utilisable pour alerter (règles de l'approbation, sauf l'approbation elle-même). */
export function isAlertZoneCandidate(zone: Zone) {
  return (
    zone.purpose !== 'MODELED_IMPACT' &&
    (Boolean(zone.geometry) || zone.maxDistanceKm != null) &&
    Boolean(zone.protectiveAction) &&
    !blank(zone.instructionFR)
  );
}

export function sourceDocumentApproved(source: Scenario['dispersionSourceFile'], now: Date) {
  return Boolean(
    source &&
      source.visibility === 'shared' &&
      source.status === 'valide' &&
      source.lifecycleState === 'APPROVED' &&
      source.revokedAt === null &&
      (!source.expiresAt || source.expiresAt > now) &&
      (!source.supersededEffectiveAt || source.supersededEffectiveAt > now),
  );
}

export function dispersionMissing(scenario: Scenario, now: Date): string[] {
  const missing = DISPERSION_REQUIRED_FIELDS.filter((f) => f !== 'dispersionSourceFileId' && blank(scenario[f])).map(
    (f) => FIELD_LABELS[f] ?? f,
  );
  if (!scenario.dispersionSourceFile) missing.unshift(FIELD_LABELS.dispersionSourceFileId);
  return missing;
}

/**
 * Scénario sur lequel guider le client : le plus avancé. Une zone approuvée
 * l'emporte ; ensuite, l'étude la plus complète (données réelles d'un
 * rapport), puis la présence d'une zone d'alerte, la revue et la validation.
 */
export function leadScenario(scenarios: Scenario[], now = new Date()): Scenario | undefined {
  const fields = DISPERSION_REQUIRED_FIELDS.length;
  const score = (s: Scenario) =>
    (s.impactZones.some((z) => z.approvedForAlerting && z.purpose !== 'MODELED_IMPACT') ? 100 : 0) +
    10 * ((fields - dispersionMissing(s, now).length) / fields) +
    (s.impactZones.some(isAlertZoneCandidate) ? 4 : 0) +
    (s.dispersionReviewedAt ? 2 : 0) +
    (s.validatedAt ? 1 : 0);
  return [...scenarios].sort((a, b) => score(b) - score(a))[0];
}

export function computeSetup(snap: SetupSnapshot): SetupSummary {
  const now = snap.now ?? new Date();
  const p = snap.profile;
  const scenarios = p?.scenarios ?? [];
  const lead = leadScenario(scenarios, now);
  const program = snap.program;
  const steps: SetupStep[] = [];
  const push = (s: SetupStep) => steps.push(s);

  // 1. Données du site
  {
    const todo: string[] = [];
    if (!p) todo.push('Indiquer le statut du site au regard du RUE');
    else if (p.assessmentStatus !== 'CONFIRMED_SUBJECT') todo.push('Confirmer que le site est assujetti au RUE (Sentinelle Population ne s’applique qu’aux sites assujettis)');
    if (!p?.substances.length) todo.push('Déclarer au moins une substance de l’annexe 1');
    if (!scenarios.length) todo.push('Créer au moins un scénario (ou importer votre PUE / rapport de dispersion)');
    if (!snap.hasGps) todo.push('Ajouter les coordonnées GPS du bâtiment (centre des zones)');
    if (p && !p.authorities) todo.push('Ajouter au moins une autorité locale (service incendie, municipalité…)');
    push({
      key: 'SITE_DATA', title: 'Données du site', required: true,
      why: 'Substances, scénarios, autorités et coordonnées du site : la base de tout le reste. Le plus simple : importer votre PUE et votre rapport de dispersion.',
      status: todo.length ? 'TODO' : 'DONE', todo, action: 'SITE_DATA', actionLabel: todo.length ? 'Compléter les données' : 'Revoir les données',
    });
  }

  // 2. Étude de dispersion du scénario principal
  {
    const todo: string[] = [];
    if (!lead) todo.push('Créer d’abord un scénario');
    else {
      const missing = dispersionMissing(lead, now);
      if (missing.length) todo.push(`Compléter l’étude du scénario « ${lead.nameFR} » : ${missing.join(', ')}`);
      if (lead.dispersionSourceFile && !sourceDocumentApproved(lead.dispersionSourceFile, now)) {
        todo.push('Faire approuver le document source dans le dossier du bâtiment (par vous si l’approbation client est activée, sinon par votre conseiller CORO)');
      }
      if (!missing.length && sourceDocumentApproved(lead.dispersionSourceFile, now) && !lead.dispersionReviewedAt) {
        todo.push('Marquer l’étude comme revue (une personne confirme les hypothèses et les limites)');
      }
    }
    push({
      key: 'DISPERSION', title: 'Étude de dispersion', required: true,
      why: 'L’alerte réelle exige une étude complète, appuyée sur un document approuvé et revue par une personne.',
      status: !lead ? 'BLOCKED' : todo.length ? 'TODO' : 'DONE', todo,
      action: lead && lead.dispersionSourceFile && !sourceDocumentApproved(lead.dispersionSourceFile, now) && dispersionMissing(lead, now).length <= 0 ? 'DOCUMENTS' : 'SCENARIO_REVIEW',
      actionLabel: 'Ouvrir l’étude du scénario', scenarioId: lead?.id,
    });
  }

  // 3. Zone d'alerte et consignes
  {
    const todo: string[] = [];
    if (lead) {
      if (!lead.defaultProtectiveAction) todo.push(`Choisir la mesure de protection par défaut du scénario « ${lead.nameFR} »`);
      if (blank(lead.publicInstructionFR)) todo.push(`Rédiger la consigne au public du scénario « ${lead.nameFR} » (le message envoyé aux citoyens)`);
      if (!lead.impactZones.some(isAlertZoneCandidate)) {
        todo.push(
          lead.impactZones.some((z) => z.purpose === 'MODELED_IMPACT')
            ? 'Créer une zone d’alerte (confinement, évacuation ou avis au public) avec sa consigne : une zone « impact modélisé » sert de référence, elle ne peut pas servir à alerter'
            : 'Créer une zone d’alerte avec son rayon, sa mesure de protection et sa consigne',
        );
      }
    }
    push({
      key: 'ALERT_ZONE', title: 'Zone d’alerte et consignes', required: true,
      why: 'Qui avertir (le rayon autour du site) et quoi leur dire (la consigne).',
      status: !lead ? 'BLOCKED' : todo.length ? 'TODO' : 'DONE', todo, action: 'SITE_DATA', actionLabel: 'Régler zones et consignes',
    });
  }

  // 4. Validation des données
  {
    const todo: string[] = [];
    if (lead) {
      if (!lead.validatedAt) todo.push(`Valider le scénario « ${lead.nameFR} »`);
      const zones = lead.impactZones.filter(isAlertZoneCandidate).filter((z) => !z.validatedAt);
      for (const z of zones) todo.push(`Valider la zone ${z.code}`);
      const subs = (p?.substances ?? []).filter((s) => !s.validatedAt).length;
      if (subs) todo.push(`Valider ${subs} substance(s)`);
    }
    push({
      key: 'VALIDATION', title: 'Validation des données', required: true,
      why: 'Chaque donnée importée ou saisie est confirmée par une personne avant de servir à alerter.',
      status: !lead ? 'BLOCKED' : todo.length ? 'TODO' : 'DONE', todo, action: 'SITE_DATA', actionLabel: 'Valider les éléments',
    });
  }

  // 5. Approbation de la zone (double contrôle)
  {
    const approved = scenarios.some((s) => s.impactZones.some((z) => z.approvedForAlerting && z.purpose !== 'MODELED_IMPACT'));
    const prerequisites = steps.slice(1, 4).every((s) => s.status === 'DONE');
    push({
      key: 'ZONE_APPROVAL', title: 'Approbation de la zone pour l’alerte', required: true,
      why: 'Une personne autorisée (permission « Approuver ») confirme le périmètre. Une zone modifiée doit être réapprouvée.',
      status: approved ? 'DONE' : prerequisites ? 'TODO' : 'BLOCKED',
      todo: approved ? [] : prerequisites ? ['Approuver la zone d’alerte du scénario principal'] : ['Terminer d’abord l’étude, la zone d’alerte et la validation'],
      action: 'SCENARIO_REVIEW', actionLabel: 'Approuver la zone', scenarioId: lead?.id,
    });
  }

  // 6. Messages prévalidés (envoi rapide en une confirmation)
  {
    const todo: string[] = [];
    if (lead) {
      const missing = messagesMissing(lead);
      if (missing.length) todo.push(`Rédiger pour « ${lead.nameFR} » : ${missing.join(', ')}`);
      else if (!lead.messagesApprovedAt) todo.push('Faire approuver les messages (permission « Approuver ») : ils partiront tels quels pendant l’urgence');
    }
    push({
      key: 'MESSAGES', title: 'Messages prêts à envoyer', required: true,
      why: 'Le message d’alerte et celui de fin d’alerte sont rédigés et approuvés à l’avance. Pendant l’urgence, il ne reste qu’à confirmer : l’alerte part en moins d’une minute.',
      status: !lead ? 'BLOCKED' : todo.length ? 'TODO' : 'DONE', todo,
      action: 'MESSAGES', actionLabel: todo.length ? 'Rédiger et approuver les messages' : 'Revoir les messages', scenarioId: lead?.id,
    });
  }

  // 7. Programme et inscription des citoyens
  {
    const todo: string[] = [];
    if (!program) todo.push('Créer le programme (nom public, textes de confidentialité et de consentement)');
    else {
      if (blank(program.nameFR)) todo.push('Donner un nom public au programme');
      if (!program.smsEnabled && !program.emailEnabled) todo.push('Activer au moins un canal (SMS ou courriel)');
      if (blank(program.privacyTextFR)) todo.push('Ajouter le texte de confidentialité');
      if (blank(program.consentTextFR) || blank(program.consentVersion)) todo.push('Ajouter le texte de consentement et sa version');
      if (!program.registrationEnabled) todo.push('Ouvrir l’inscription des citoyens');
      if (program.status !== 'ACTIVE' && program.status !== 'SUSPENDED') todo.push('Activer le programme');
    }
    push({
      key: 'PROGRAM', title: 'Programme et page d’inscription', required: true,
      why: 'La page publique où les voisins du site s’inscrivent pour recevoir les alertes.',
      status: todo.length ? 'TODO' : 'DONE', todo, action: 'PROGRAM_SETTINGS', actionLabel: 'Configurer le programme',
    });
  }

  // 8. Inscrits (recommandé)
  push({
    key: 'SUBSCRIBERS', title: 'Faire connaître l’inscription', required: false,
    why: 'Sans inscrits, une alerte ne joint personne. Diffusez le lien et le QR (municipalité, voisins, affiche).',
    status: snap.activeSubscribers > 0 ? 'DONE' : 'TODO',
    todo: snap.activeSubscribers > 0 ? [`${snap.activeSubscribers} personne(s) inscrite(s)`] : ['Aucune personne inscrite pour l’instant'],
    action: 'SHARE_REGISTRATION', actionLabel: 'Obtenir le lien et le QR',
  });

  // 9. Test (recommandé)
  push({
    key: 'TEST', title: 'Alerte de test', required: false,
    why: 'Une alerte de type « Test » vérifie toute la chaîne sans alarmer : préparation, validation, envoi, preuve.',
    status: snap.testAlertsSent > 0 ? 'DONE' : 'TODO',
    todo: snap.testAlertsSent > 0 ? [] : ['Faire une alerte de test'],
    action: 'TEST_ALERT', actionLabel: 'Préparer une alerte de test',
  });

  const required = steps.filter((s) => s.required);
  const doneRequired = required.filter((s) => s.status === 'DONE').length;
  const next = steps.find((s) => s.status !== 'DONE') ?? null;
  const allRequired = doneRequired === required.length;
  const mode = program?.deliveryMode ?? null;

  let state: SetupSummary['state'];
  let headline: string;
  let detail: string;
  if (program?.status === 'SUSPENDED') {
    state = 'SUSPENDED';
    headline = 'Programme suspendu';
    detail = 'Aucune alerte ne peut être envoyée tant que le programme n’est pas réactivé.';
  } else if (allRequired && mode === 'LIVE') {
    state = 'READY_LIVE';
    headline = 'Prêt à alerter la population';
    detail = 'Les alertes seront réellement envoyées aux personnes inscrites dans la zone approuvée.';
  } else if (allRequired) {
    state = 'READY_TEST';
    headline = 'Prêt — en mode test';
    detail = 'Tout est en place. En mode test, rien n’est envoyé aux citoyens : CORO passe en envoi réel à la fin de la mise en service.';
  } else if (doneRequired === 0) {
    state = 'NOT_STARTED';
    headline = 'Mise en service à faire';
    detail = 'Suivez les étapes dans l’ordre. Commencez par importer votre PUE et votre rapport de dispersion.';
  } else {
    state = 'IN_PROGRESS';
    headline = `Mise en service : ${doneRequired} étape(s) sur ${required.length}`;
    detail = next ? `Prochaine étape : ${next.title.toLowerCase()}.` : '';
  }

  return {
    state,
    headline,
    detail,
    done: doneRequired,
    total: required.length,
    deliveryMode: mode,
    nextStepKey: next?.key ?? null,
    steps,
  };
}
