-- Vocabulaire (5 déc. 2026) : le portail et le site disent « entrepreneur », jamais l'anglicisme « contracteur ».
-- Données seulement, aucune structure. L'adresse de l'article (slug) et le nom du fichier image restent inchangés
-- pour ne casser aucun lien ; la version anglaise (« contractors ») est correcte et n'est pas touchée.
UPDATE "BlogPost"
SET
  "titleFr"    = REPLACE("titleFr", 'contracteurs', 'entrepreneurs'),
  "excerptFr"  = REPLACE("excerptFr", 'contracteurs', 'entrepreneurs'),
  "seoTitleFr" = REPLACE("seoTitleFr", 'contracteurs', 'entrepreneurs'),
  "seoDescFr"  = REPLACE("seoDescFr", 'contracteurs', 'entrepreneurs'),
  "contentFr"  = REPLACE(
                   REPLACE(
                     REPLACE(
                       REPLACE(
                         REPLACE("contentFr", 'contracteurs', 'entrepreneurs'),
                       'Contracteurs', 'Entrepreneurs'),
                     'contracteur', 'entrepreneur'),
                   'visiteurs-entrepreneurs-evacuation', 'visiteurs-contracteurs-evacuation'),
                 '<div class="a5-icon">C</div>', '<div class="a5-icon">En</div>')
WHERE "slug" = 'gerer-visiteurs-contracteurs-evacuation';
