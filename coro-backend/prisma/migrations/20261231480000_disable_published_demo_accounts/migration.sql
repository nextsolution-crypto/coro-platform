-- Comptes démo et test dont le mot de passe a été publié dans le dépôt public (8 déc. 2026).
-- Les scripts de démo lisent désormais le mot de passe dans l'environnement ; ces comptes sont neutralisés.
-- Désactivation plutôt que suppression : la table User est référencée par de nombreuses tables et une
-- suppression refusée par une clé étrangère bloquerait le déploiement. Le compte désactivé ne peut plus se
-- connecter (isActive vérifié avant le mot de passe) et ses sessions ouvertes sont invalidées (authVersion).
-- Données seulement, aucune structure ; sans effet si les comptes n'existent pas.
UPDATE "User"
SET
  "isActive" = false,
  "password" = '!desactive-' || md5(random()::text || clock_timestamp()::text),
  "authVersion" = "authVersion" + 1,
  "updatedAt" = NOW()
WHERE "email" IN (
  'admin@demo.getcoro.io',
  'jean.dupont@demo.getcoro.io',
  'marie.leclair@demo.getcoro.io',
  'test@firmeabc.com'
);
