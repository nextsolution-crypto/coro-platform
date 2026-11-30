import { DocumentType, PilotPhase } from '@prisma/client';

export type PilotChecklistDefinition = {
  phase: PilotPhase;
  checkKey: string;
  label: string;
};

const phase = (
  phaseName: PilotPhase,
  definitions: Array<[string, string]>,
): PilotChecklistDefinition[] =>
  definitions.map(([checkKey, label]) => ({
    phase: phaseName,
    checkKey,
    label,
  }));

/**
 * Liste de recette de bout en bout. Le type de document du projet ciblé
 * (PMU, PSI, PCA…) adapte les libellés documentaires ; les contrôles sans
 * objet pour ce type se marquent « Non applicable ».
 * Revue du 30 nov. 2026 : ajout des modules livrés depuis la première version
 * (bouton panique, alarme double étape, mandats partenaires, CORO Display,
 * documents hors ligne, import des employés, consentement SMS, parcours
 * commercial et activation des droits, activation de CORO Network).
 */
export function pilotChecklist(
  documentType: DocumentType | string = 'PMU',
): PilotChecklistDefinition[] {
  const doc = String(documentType || 'PMU');
  return [
    ...phase(PilotPhase.FOUNDATION, [
      ['foundation.client', 'Client créé et rattaché à la bonne organisation'],
      ['foundation.building', 'Bâtiment créé et rattaché au bon client'],
      [
        'foundation.project',
        `Projet ${doc} créé sans modifier les documents existants`,
      ],
      [
        'foundation.identities',
        'Comptes conseiller, réviseur et client actifs avec MFA',
      ],
      [
        'foundation.isolation',
        'Accès refusé hors de l’organisation et hors affectation',
      ],
      [
        'foundation.employee-import',
        'Import des employés (CSV) sans doublon, NIP générés',
      ],
      [
        'foundation.sms-consent',
        'SMS envoyés seulement aux personnes ayant consenti',
      ],
    ]),
    ...phase(PilotPhase.CONFIGURATION, [
      ['configuration.identity', 'Identification et responsables du bâtiment'],
      [
        'configuration.occupancy',
        'Occupation, horaires et personnes à mobilité réduite',
      ],
      ['configuration.fire', 'Protection incendie et déficiences documentées'],
      [
        'configuration.utilities',
        'Utilités, alimentation d’urgence et ventilation de sécurité',
      ],
      [
        'configuration.hazards',
        'Matières dangereuses et équipements critiques',
      ],
      [
        'configuration.preview',
        'Aperçu du configurateur cohérent et conservé après rechargement',
      ],
    ]),
    ...phase(PilotPhase.DOCUMENT_GENERATION, [
      [
        'document.generate',
        `Génération du ${doc} identique d’une fois à l’autre`,
      ],
      [
        'document.edit',
        'Modification et sauvegarde sans perte ni écrasement silencieux',
      ],
      [
        'document.version',
        'Version et contenu soumis clairement identifiables',
      ],
      ['document.private-file', 'Document privé ouvrable et téléchargeable'],
      ['document.pdf', 'PDF complet, ouvrable et rattaché au projet'],
      [
        'document.offline',
        'Document approuvé consultable hors ligne dans le portail',
      ],
    ]),
    ...phase(PilotPhase.INTERNAL_REVIEW, [
      ['review.submit', 'Soumission au réviseur indépendant'],
      [
        'review.correction-request',
        'Demande de correction sans faux message de réussite',
      ],
      [
        'review.advisor-return',
        'Retour au conseiller avec les commentaires conservés',
      ],
      [
        'review.resubmit',
        'Correction, nouvelle version et nouvelle soumission',
      ],
      [
        'review.independent-decision',
        'Auto-approbation refusée, décision indépendante inscrite à l’audit',
      ],
    ]),
    ...phase(PilotPhase.CLIENT_APPROVAL, [
      ['client.publish', 'Version à approuver publiée au bon compte client'],
      [
        'client.scope',
        'Siège social et gestionnaire voient seulement leurs bâtiments',
      ],
      ['client.comment', 'Commentaire client attribué à son véritable auteur'],
      [
        'client.correction-loop',
        'Correction client retournée au conseiller puis republiée',
      ],
      [
        'client.approval',
        'Approbation client et version finale non modifiable',
      ],
      [
        'client.uploaded-approval',
        'Document déposé par le client soumis à approbation si le réglage est actif',
      ],
      [
        'client.partner-mandate',
        'Mandat partenaire : publication automatique, le plan approuvé le plus récent fait foi',
      ],
    ]),
    ...phase(PilotPhase.KNOWLEDGE_AI, [
      [
        'knowledge.eligibility',
        'Seule la version approuvée en vigueur est indexée',
      ],
      [
        'knowledge.retrieval',
        `Information propre au ${doc} retrouvée fidèlement`,
      ],
      [
        'knowledge.citation',
        'Citation ouvrable vers la source et la version exactes',
      ],
      [
        'knowledge.refresh',
        'Nouvelle version ou retrait : les anciens résultats disparaissent',
      ],
      [
        'knowledge.authorization',
        'Aucun contenu ni citation hors du périmètre de l’utilisateur',
      ],
      [
        'ai.grounding',
        'Réponse fondée sur les sources, incertitude dite clairement',
      ],
    ]),
    ...phase(PilotPhase.INCIDENT_SENTINELLE, [
      ['incident.exercise', 'Exercice clairement distingué d’un incident réel'],
      [
        'incident.procedure',
        'Procédure, provenance et fiche d’intervention cohérentes',
      ],
      [
        'incident.timeline',
        'Chronologie fidèle, chaque action attribuée à son auteur',
      ],
      [
        'incident.panic',
        'Bouton panique vérifié en exercice : message bilingue, script 911, 3 niveaux de contacts',
      ],
      [
        'incident.fire-alarm',
        'Alarme simple ou double étape : dénombrement par étage ou par locataire',
      ],
      [
        'sentinelle.presence',
        'Employés, visiteurs et sous-traitants fictifs recensés',
      ],
      ['sentinelle.report', 'Rapport de présence ouvrable et exportable'],
      [
        'display.emergency',
        'CORO Display : plan d’évacuation affiché, bascule en mode urgence',
      ],
      [
        'incident.no-external-effects',
        'Aucune alarme ni communication externe réelle',
      ],
    ]),
    ...phase(PilotPhase.EXERCISE_REX, [
      ['rex.create', 'REX créé depuis l’exercice terminé'],
      ['rex.finding', 'Constat et recommandation traçables'],
      ['rex.action', 'Action corrective avec responsable et échéance'],
      ['rex.evidence', 'Preuve ajoutée et vérifiée par une autre personne'],
      ['rex.close', 'Fermeture conforme, rapport PDF en 7 sections'],
    ]),
    ...phase(PilotPhase.RESILIENCE, [
      [
        'resilience.snapshot',
        'Indice CORO recalculé depuis les données autorisées',
      ],
      [
        'resilience.exercise',
        'Exercice et action corrective comptés une seule fois',
      ],
      ['resilience.scope', 'Aucune donnée tirée d’un bâtiment hors périmètre'],
    ]),
    ...phase(PilotPhase.NETWORK, [
      [
        'network.activation',
        'CORO Network préparé et activé par le super admin, parc amorcé par le responsable',
      ],
      ['network.assignment', 'Délégations du parc cohérentes et limitées'],
      [
        'network.shared-content',
        'Contenu partagé selon sa portée : globale, organisation ou projet',
      ],
      [
        'network.revocation',
        'Retrait de délégation effectif dès la requête suivante',
      ],
    ]),
    ...phase(PilotPhase.FINANCIAL, [
      [
        'commercial.offer',
        'Simulateur : offre calculée, « comprend / ne comprend pas » à jour',
      ],
      [
        'commercial.activation',
        'Contrat activé : les droits des abonnements vendus s’ouvrent',
      ],
      [
        'financial.assumptions',
        'Hypothèses de démonstration clairement identifiées',
      ],
      [
        'financial.timelogs',
        'Activités et temps fictifs alimentent les calculs',
      ],
      [
        'financial.aggregates',
        'Totaux complets et limités au périmètre autorisé',
      ],
      ['financial.no-global-rate-change', 'Aucun tarif réel ou global modifié'],
    ]),
    ...phase(PilotPhase.SECURITY_RECOVERY, [
      [
        'security.session-switch',
        'Aucune donnée restante après changement de compte',
      ],
      [
        'security.failure-recovery',
        'Panne simulée : erreur visible et reprise sans doublon',
      ],
      [
        'security.audit',
        'Actions et décisions importantes présentes dans l’audit',
      ],
      ['security.reset', 'Remise à zéro limitée aux données du scénario'],
      [
        'security.communications',
        'Communications toujours simulées ou bloquées',
      ],
      [
        'security.residual-access',
        'Aucun accès temporaire restant après la clôture',
      ],
    ]),
  ];
}
