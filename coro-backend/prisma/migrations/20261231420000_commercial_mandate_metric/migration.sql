-- Grille firmes-conseils : prix selon le nombre de mandats créés dans l'année.
ALTER TYPE "PricingModel" ADD VALUE IF NOT EXISTS 'PER_MANDATE';
ALTER TYPE "PriceMetric" ADD VALUE IF NOT EXISTS 'MANDATE';
