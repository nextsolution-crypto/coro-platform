-- CORO Display devient une option vendue à part (docs/CORO_PERIMETRE_MODULES.md).
-- Valeur d'énumération seule : aucun droit n'est créé, aucun client n'est touché.
ALTER TYPE "CapabilityCode" ADD VALUE IF NOT EXISTS 'DISPLAY';
