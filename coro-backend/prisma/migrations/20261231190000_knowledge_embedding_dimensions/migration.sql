-- CORO Knowledge : la contrainte d'origine n'acceptait que les vecteurs
-- locaux de 64 dimensions. Les vecteurs sémantiques e5-small (384) et
-- Titan V2 (512) faisaient échouer toute nouvelle indexation et tout
-- rattrapage. Assouplissement rétrocompatible : 64, 384 ou 512.
ALTER TABLE "ProjectFileKnowledgeChunk" DROP CONSTRAINT IF EXISTS "ProjectFileKnowledgeChunk_embedding_check";
ALTER TABLE "ProjectFileKnowledgeChunk"
  ADD CONSTRAINT "ProjectFileKnowledgeChunk_embedding_check"
  CHECK (cardinality("embedding") IN (64, 384, 512));
