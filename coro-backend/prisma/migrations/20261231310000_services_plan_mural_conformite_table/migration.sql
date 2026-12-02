-- Services vendus (types d'activité CORO) : « Plan d'évacuation mural » et « Visite de conformité »
-- deviennent des activités à part entière, et « Exercice de table » reçoit sa propre liste de
-- tâches (il recevait jusqu'ici celle de l'exercice d'évacuation). Idempotent ; les réglages
-- propres à une organisation (politiques organisation) ne sont pas touchés.

INSERT INTO "ActivityType" ("id", "code", "nameFR", "nameEN", "descriptionFR", "visualToken", "iconKey", "defaultDurationMinutes", "clientBookableDefault", "isSystem", "displayOrder", "createdAt", "updatedAt") VALUES
  ('coro-activity-type-visite-conformite', 'visite_conformite', 'Visite de conformité', 'Compliance visit',
   'Visite sur site pour vérifier la conformité du bâtiment et des mesures d''urgence, avec rapport.', 'CYAN', 'AUDIT', 120, true, true, 8, now(), now()),
  ('coro-activity-type-plan-evacuation-mural', 'plan_evacuation_mural', 'Plan d''évacuation mural', 'Wall evacuation plan',
   'Production, impression et installation des plans d''évacuation muraux.', 'SLATE', 'DOCUMENT', NULL, false, true, 15, now(), now())
ON CONFLICT DO NOTHING;

-- Nouvelle liste globale « Exercice de table ».
INSERT INTO "TaskList" ("id", "name", "description", "category", "documentTypes", "organizationId", "isActive", "isDefault", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'Exercice de table',
       'Tâches pour la conception, l''animation et le rapport d''un exercice de table (simulation en salle)',
       'ACTIVITE', ARRAY[]::text[], NULL, true, true, now(), now()
WHERE NOT EXISTS (SELECT 1 FROM "TaskList" l WHERE l."name" = 'Exercice de table' AND l."organizationId" IS NULL);

INSERT INTO "TaskTemplate" ("id", "taskListId", "categoryName", "taskTitle", "documentTypes", "order", "isActive", "organizationId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, l."id", t.category, t.title, ARRAY[]::text[], t.ord, true, NULL, now(), now()
FROM (VALUES
  ('PRÉPARATION', 'Prise de contact avec le client et définition des objectifs de l''exercice', 1),
  ('PRÉPARATION', 'Choisir le scénario et identifier les participants (cellule de crise, équipe d''urgence)', 2),
  ('PRÉPARATION', 'Rédiger le scénario, la chronologie et les injects', 3),
  ('PRÉPARATION', 'Préparer le matériel d''animation et la grille d''observation', 4),
  ('PRÉPARATION', 'Fixer la date et la salle, convoquer les participants', 5),
  ('OPÉRATION', 'Animation de l''exercice de table', 1),
  ('OPÉRATION', 'Observation et prise de notes selon la grille', 2),
  ('OPÉRATION', 'Débriefing à chaud avec les participants', 3),
  ('OPÉRATION', 'Rédaction du rapport d''exercice et des recommandations', 4),
  ('OPÉRATION', 'Validation, contrôle qualité', 5),
  ('APPROBATION CLIENT', 'Envoi du rapport au client format PDF', 1),
  ('APPROBATION CLIENT', 'Présentation des recommandations au client', 2),
  ('ADMINISTRATION', 'Demande de facturation', 1)
) AS t(category, title, ord)
JOIN "TaskList" l ON l."name" = 'Exercice de table' AND l."organizationId" IS NULL
WHERE NOT EXISTS (SELECT 1 FROM "TaskTemplate" x WHERE x."taskListId" = l."id" AND x."taskTitle" = t.title);

UPDATE "TaskList" SET "description" = 'Tâches pour la planification et l''exécution d''un exercice d''évacuation', "updatedAt" = now()
WHERE "name" = 'Exercice d''évacuation' AND "organizationId" IS NULL
  AND "description" = 'Tâches pour la planification et l''exécution d''un exercice d''évacuation ou de table';

-- Exercice de table : la liste « Exercice d'évacuation » est remplacée par « Exercice de table »
-- dans le réglage CORO (seulement si c'était encore le réglage d'origine).
UPDATE "ActivityTypeTaskList" a
SET "taskListId" = tbl."id", "updatedAt" = now()
FROM "ActivityTypeTaskListPolicy" p
JOIN "ActivityType" t ON t."id" = p."activityTypeId" AND t."code" = 'exercice_table' AND t."organizationId" IS NULL AND t."isSystem" = true,
     "TaskList" evac,
     "TaskList" tbl
WHERE a."policyId" = p."id" AND p."organizationId" IS NULL
  AND evac."name" = 'Exercice d''évacuation' AND evac."organizationId" IS NULL AND a."taskListId" = evac."id"
  AND tbl."name" = 'Exercice de table' AND tbl."organizationId" IS NULL AND tbl."isActive" = true
  AND NOT EXISTS (SELECT 1 FROM "ActivityTypeTaskList" z WHERE z."policyId" = p."id" AND z."taskListId" = tbl."id");

-- Réglage CORO des nouveaux services : chacun reçoit sa liste (si aucun réglage n'existe encore).
WITH mapping(code, list_name) AS (
  VALUES
    ('visite_conformite', 'Visite de conformité'),
    ('plan_evacuation_mural', 'Plan d''évacuation mural'),
    ('exercice_table', 'Exercice de table')
),
resolved AS (
  SELECT t."id" AS activity_type_id, l."id" AS task_list_id
  FROM mapping m
  JOIN "ActivityType" t ON t."code" = m.code AND t."organizationId" IS NULL AND t."isSystem" = true
  JOIN LATERAL (
    SELECT "id" FROM "TaskList" WHERE "name" = m.list_name AND "organizationId" IS NULL AND "isActive" = true
    ORDER BY "createdAt" ASC LIMIT 1
  ) l ON true
),
new_policies AS (
  INSERT INTO "ActivityTypeTaskListPolicy" ("id", "activityTypeId", "organizationId", "mode", "createdAt", "updatedAt")
  SELECT gen_random_uuid()::text, r.activity_type_id, NULL, 'REPLACE', now(), now()
  FROM resolved r
  WHERE NOT EXISTS (
    SELECT 1 FROM "ActivityTypeTaskListPolicy" p WHERE p."activityTypeId" = r.activity_type_id AND p."organizationId" IS NULL
  )
  RETURNING "id", "activityTypeId"
)
INSERT INTO "ActivityTypeTaskList" ("id", "policyId", "taskListId", "displayOrder", "isActive", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, p."id", r.task_list_id, 0, true, now(), now()
FROM new_policies p JOIN resolved r ON r.activity_type_id = p."activityTypeId";
