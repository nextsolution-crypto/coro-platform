-- Envoi réel de toute la démo (courriels et SMS), désactivé par défaut.
ALTER TABLE "DemoEnvironment" ADD COLUMN "liveCommunications" BOOLEAN NOT NULL DEFAULT false;
