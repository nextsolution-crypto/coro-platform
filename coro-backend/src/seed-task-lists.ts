import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding task lists...');

  const TASK_LISTS = [
    {
      name: 'Production documentaire',
      description: 'Tâches standard pour la production d\'un document de mesures d\'urgence',
      category: 'DOCUMENT',
      documentTypes: ['PMU', 'PSI', 'PCA', 'PGC', 'PRA', 'PUE'],
      isDefault: true,
      templates: [
        { categoryName: 'PRÉPARATION', taskTitle: 'Prise de contact avec le client', order: 1 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Relecture du document en vigueur si mise à jour', order: 2 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Demande de documentation de projet', order: 3 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Préparation des plans pour le relevé technique', order: 4 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Fixer le rendez-vous pour le relevé technique', order: 5 },
        { categoryName: 'OPÉRATION', taskTitle: 'Visite pour le relevé technique', order: 1 },
        { categoryName: 'OPÉRATION', taskTitle: 'Téléchargement des médias sur le Drive', order: 2 },
        { categoryName: 'OPÉRATION', taskTitle: 'Écriture et/ou mise à jour du document', order: 3 },
        { categoryName: 'OPÉRATION', taskTitle: "Mise à jour des plans pour l'équipe graphique", order: 4 },
        { categoryName: 'OPÉRATION', taskTitle: "Envoi des plans à l'équipe graphique", order: 5 },
        { categoryName: 'OPÉRATION', taskTitle: "Vérification des plans de l'équipe graphique", order: 6 },
        { categoryName: 'OPÉRATION', taskTitle: "Déposer les plans de l'équipe graphique dans le Drive", order: 7 },
        { categoryName: 'VÉRIFICATIONS INTERNES', taskTitle: 'Révision supérieure', order: 1 },
        { categoryName: 'VÉRIFICATIONS INTERNES', taskTitle: 'Validation, contrôle qualité', order: 2 },
        { categoryName: 'APPROBATION CLIENT', taskTitle: 'Valider avec la direction que le mandat est facturé à 100 %', order: 1 },
        { categoryName: 'APPROBATION CLIENT', taskTitle: 'Envoi du document PDF au client pour approbation', order: 2 },
        { categoryName: 'MANUTENTION', taskTitle: 'Valider avec le client l\'adresse de livraison', order: 1 },
        { categoryName: 'MANUTENTION', taskTitle: "Envoi des documents à l'imprimeur pour impression et envoi au client", order: 2 },
        { categoryName: 'ADMINISTRATION', taskTitle: 'Demande de facturation', order: 1 },
      ],
    },
    {
      name: 'Exercice d\'évacuation',
      description: 'Tâches pour la planification et l\'exécution d\'un exercice d\'évacuation',
      category: 'ACTIVITE',
      documentTypes: [],
      isDefault: true,
      templates: [
        { categoryName: 'PRÉPARATION', taskTitle: 'Prise de contact avec le client', order: 1 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Fixer le rdv pour l\'exercice', order: 2 },
        { categoryName: 'OPÉRATION', taskTitle: 'Exercice d\'évacuation', order: 1 },
        { categoryName: 'OPÉRATION', taskTitle: 'Écriture du rapport d\'exercice', order: 2 },
        { categoryName: 'OPÉRATION', taskTitle: 'Validation, contrôle qualité', order: 3 },
        { categoryName: 'OPÉRATION', taskTitle: 'Envoi du rapport au client format PDF', order: 4 },
        { categoryName: 'OPÉRATION', taskTitle: 'Déposer les fichiers dans le Drive', order: 5 },
        { categoryName: 'ADMINISTRATION', taskTitle: 'Demande de facturation', order: 1 },
      ],
    },
    {
      name: 'Exercice de table',
      description: 'Tâches pour la conception, l\'animation et le rapport d\'un exercice de table (simulation en salle)',
      category: 'ACTIVITE',
      documentTypes: [],
      isDefault: true,
      templates: [
        { categoryName: 'PRÉPARATION', taskTitle: 'Prise de contact avec le client et définition des objectifs de l\'exercice', order: 1 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Choisir le scénario et identifier les participants (cellule de crise, équipe d\'urgence)', order: 2 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Rédiger le scénario, la chronologie et les injects', order: 3 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Préparer le matériel d\'animation et la grille d\'observation', order: 4 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Fixer la date et la salle, convoquer les participants', order: 5 },
        { categoryName: 'OPÉRATION', taskTitle: 'Animation de l\'exercice de table', order: 1 },
        { categoryName: 'OPÉRATION', taskTitle: 'Observation et prise de notes selon la grille', order: 2 },
        { categoryName: 'OPÉRATION', taskTitle: 'Débriefing à chaud avec les participants', order: 3 },
        { categoryName: 'OPÉRATION', taskTitle: 'Rédaction du rapport d\'exercice et des recommandations', order: 4 },
        { categoryName: 'OPÉRATION', taskTitle: 'Validation, contrôle qualité', order: 5 },
        { categoryName: 'APPROBATION CLIENT', taskTitle: 'Envoi du rapport au client format PDF', order: 1 },
        { categoryName: 'APPROBATION CLIENT', taskTitle: 'Présentation des recommandations au client', order: 2 },
        { categoryName: 'ADMINISTRATION', taskTitle: 'Demande de facturation', order: 1 },
      ],
    },
    {
      name: 'Formation mesures d\'urgence',
      description: 'Tâches pour la préparation et la livraison d\'une formation en mesures d\'urgence',
      category: 'ACTIVITE',
      documentTypes: [],
      isDefault: true,
      templates: [
        { categoryName: 'PRÉPARATION', taskTitle: 'Prise de contact avec le client', order: 1 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Fixer le rdv pour la formation', order: 2 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Préparation du support pédagogique', order: 3 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Validation, contrôle qualité', order: 4 },
        { categoryName: 'OPÉRATION', taskTitle: 'Formation client', order: 1 },
        { categoryName: 'OPÉRATION', taskTitle: 'Déposer les fichiers dans le Drive', order: 2 },
        { categoryName: 'ADMINISTRATION', taskTitle: 'Demande de facturation', order: 1 },
      ],
    },
    {
      name: 'Plan d\'évacuation mural',
      description: 'Tâches pour la production et l\'installation de plans d\'évacuation muraux',
      category: 'DOCUMENT',
      documentTypes: [],
      isDefault: true,
      templates: [
        { categoryName: 'PRÉPARATION', taskTitle: 'Prise de contact avec le client', order: 1 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Demande de documentation de projet', order: 2 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Fixer le rdv pour le relevé technique', order: 3 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Préparation des plans pour le relevé technique', order: 4 },
        { categoryName: 'OPÉRATION', taskTitle: 'Visite pour le relevé technique', order: 1 },
        { categoryName: 'OPÉRATION', taskTitle: 'Téléchargement des documents / médias sur le Drive', order: 2 },
        { categoryName: 'OPÉRATION', taskTitle: "Mise au propre des plans pour l'équipe graphique", order: 3 },
        { categoryName: 'OPÉRATION', taskTitle: "Envoi des plans à l'équipe graphique", order: 4 },
        { categoryName: 'OPÉRATION', taskTitle: "Vérification des plans de l'équipe graphique", order: 5 },
        { categoryName: 'OPÉRATION', taskTitle: "Déposer les plans de l'équipe graphique dans le Drive", order: 6 },
        { categoryName: 'OPÉRATION', taskTitle: 'Validation, contrôle qualité', order: 7 },
        { categoryName: 'APPROBATION CLIENT', taskTitle: 'Validation de facturation client à 100% avant envoi', order: 1 },
        { categoryName: 'APPROBATION CLIENT', taskTitle: 'Envoi du document PDF au client pour approbation', order: 2 },
        { categoryName: 'IMPRESSION / LIVRAISON / INSTALLATION', taskTitle: "Envoi des documents à l'imprimeur", order: 1 },
        { categoryName: 'IMPRESSION / LIVRAISON / INSTALLATION', taskTitle: 'Installation des plans chez le client', order: 2 },
        { categoryName: 'IMPRESSION / LIVRAISON / INSTALLATION', taskTitle: "Clôturer le projet avec l'équipe graphique", order: 3 },
        { categoryName: 'ADMINISTRATION', taskTitle: 'Demande de facturation', order: 1 },
      ],
    },
    {
      name: 'Visite de conformité',
      description: 'Tâches pour la réalisation d\'une visite de conformité sur site',
      category: 'ACTIVITE',
      documentTypes: [],
      isDefault: true,
      templates: [
        { categoryName: 'PRÉPARATION', taskTitle: 'Prise de contact avec le client', order: 1 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Relecture du document en vigueur', order: 2 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Fixer le rdv pour la visite de conformité', order: 3 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Préparation de la grille d\'évaluation', order: 4 },
        { categoryName: 'OPÉRATION', taskTitle: 'Visite de conformité sur site', order: 1 },
        { categoryName: 'OPÉRATION', taskTitle: 'Téléchargement des médias sur le Drive', order: 2 },
        { categoryName: 'OPÉRATION', taskTitle: 'Rédaction du rapport de conformité', order: 3 },
        { categoryName: 'OPÉRATION', taskTitle: 'Validation, contrôle qualité', order: 4 },
        { categoryName: 'APPROBATION CLIENT', taskTitle: 'Envoi du rapport au client format PDF', order: 1 },
        { categoryName: 'ADMINISTRATION', taskTitle: 'Demande de facturation', order: 1 },
      ],
    },
    {
      name: 'Relevé technique',
      description: 'Tâches pour la visite de relevé technique d\'un bâtiment',
      category: 'ACTIVITE',
      documentTypes: [],
      isDefault: true,
      templates: [
        { categoryName: 'PRÉPARATION', taskTitle: 'Prise de contact avec le client', order: 1 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Demander les plans et les documents existants', order: 2 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Confirmer le rendez-vous et l\'accès au bâtiment', order: 3 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Préparer la liste de vérification du relevé', order: 4 },
        { categoryName: 'OPÉRATION', taskTitle: 'Relevé technique sur site', order: 1 },
        { categoryName: 'OPÉRATION', taskTitle: 'Photos des équipements, issues et points de rassemblement', order: 2 },
        { categoryName: 'OPÉRATION', taskTitle: 'Téléchargement des médias sur le Drive', order: 3 },
        { categoryName: 'OPÉRATION', taskTitle: 'Compléter le configurateur à partir du relevé', order: 4 },
        { categoryName: 'APPROBATION CLIENT', taskTitle: 'Confirmer au client la date de livraison prévue', order: 1 },
      ],
    },
    {
      name: 'Inspection',
      description: 'Tâches pour une inspection sur site et son rapport',
      category: 'ACTIVITE',
      documentTypes: [],
      isDefault: true,
      templates: [
        { categoryName: 'PRÉPARATION', taskTitle: 'Prise de contact avec le client', order: 1 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Revue des documents et des inspections antérieures', order: 2 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Confirmer le rendez-vous et l\'accès au bâtiment', order: 3 },
        { categoryName: 'PRÉPARATION', taskTitle: 'Préparer la grille d\'inspection', order: 4 },
        { categoryName: 'OPÉRATION', taskTitle: 'Inspection sur site', order: 1 },
        { categoryName: 'OPÉRATION', taskTitle: 'Photos et consignation des constats', order: 2 },
        { categoryName: 'OPÉRATION', taskTitle: 'Téléchargement des médias sur le Drive', order: 3 },
        { categoryName: 'OPÉRATION', taskTitle: 'Rédaction du rapport d\'inspection', order: 4 },
        { categoryName: 'OPÉRATION', taskTitle: 'Validation, contrôle qualité', order: 5 },
        { categoryName: 'APPROBATION CLIENT', taskTitle: 'Envoi du rapport au client format PDF', order: 1 },
        { categoryName: 'APPROBATION CLIENT', taskTitle: 'Présentation des recommandations au client', order: 2 },
        { categoryName: 'ADMINISTRATION', taskTitle: 'Demande de facturation', order: 1 },
      ],
    },
  ];

  for (const listData of TASK_LISTS) {
    const { templates, ...listInfo } = listData;

    // Vérifier si la liste existe déjà
    const existing = await prisma.taskList.findFirst({
      where: { name: listInfo.name, organizationId: null },
    });

    if (existing) {
      console.log(`Liste déjà existante: ${listInfo.name} — ignorée`);
      continue;
    }

    const list = await prisma.taskList.create({
      data: {
        ...listInfo,
        organizationId: null,
      },
    });

    await prisma.taskTemplate.createMany({
      data: templates.map(t => ({
        ...t,
        taskListId: list.id,
        documentTypes: [],
        organizationId: null,
        isActive: true,
      })),
    });

    console.log(`✓ Liste créée: ${list.name} (${templates.length} tâches)`);
  }

  // Réglage CORO par défaut : relier chaque type d'activité système à sa liste globale
  // (mêmes correspondances que les migrations 20261231050000, 20261231100000 et 20261231310000).
  const DEFAULT_LINKS: Array<[string, string[]]> = [
    ['creation_document', ['Production documentaire']],
    ['formation_equipe_urgence', ["Formation mesures d'urgence"]],
    ['formation_equipe_urgence_exercice', ["Formation mesures d'urgence", "Exercice d'évacuation"]],
    ['formation_travail_chaud', ["Formation mesures d'urgence"]],
    ['formation_coordonnateur', ["Formation mesures d'urgence"]],
    ['formation_epi', ["Formation mesures d'urgence"]],
    ['formation_communication', ["Formation mesures d'urgence"]],
    ['formation_comportement', ["Formation mesures d'urgence"]],
    ['formation_locataires', ["Formation mesures d'urgence"]],
    ['formation_sst_batiment_occupe', ["Formation mesures d'urgence"]],
    ['exercice_table', ['Exercice de table']],
    ['exercice_evacuation', ["Exercice d'évacuation"]],
    ['releve_technique', ['Relevé technique']],
    ['inspection_securite_physique', ['Inspection']],
    ['inspection_code', ['Inspection']],
    ['visite_conformite', ['Visite de conformité']],
    ['plan_evacuation_mural', ["Plan d'évacuation mural"]],
  ];
  for (const [code, listNames] of DEFAULT_LINKS) {
    const type = await prisma.activityType.findFirst({ where: { code, organizationId: null, isSystem: true } });
    if (!type) continue;
    const existingPolicy = await prisma.activityTypeTaskListPolicy.findFirst({ where: { activityTypeId: type.id, organizationId: null } });
    if (existingPolicy) continue;
    const lists: Array<{ id: string }> = [];
    for (const name of listNames) {
      const list = await prisma.taskList.findFirst({ where: { name, organizationId: null, isActive: true } });
      if (list) lists.push(list);
    }
    if (!lists.length) continue;
    await prisma.activityTypeTaskListPolicy.create({ data: {
      activityTypeId: type.id, organizationId: null, mode: 'REPLACE',
      associations: { create: lists.map((list, displayOrder) => ({ taskListId: list.id, displayOrder })) },
    } });
    console.log(`✓ Listes par défaut reliées : ${code}`);
  }

  console.log('Seed terminé.');
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());