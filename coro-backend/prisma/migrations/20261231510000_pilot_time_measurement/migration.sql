-- Mesure du pilote (gain de temps) : comparaison des heures, journal des saisies et minutes actives.
CREATE TYPE "TimeComparisonStatus" AS ENUM ('OPEN', 'FROZEN');

CREATE TABLE "TimeComparison" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "coroProjectId" TEXT NOT NULL,
    "baselineLabel" TEXT NOT NULL,
    "status" "TimeComparisonStatus" NOT NULL DEFAULT 'OPEN',
    "createdById" TEXT NOT NULL,
    "frozenById" TEXT,
    "frozenAt" TIMESTAMP(3),
    "frozenReport" JSONB,
    "sha256" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TimeComparison_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TimeComparison_organizationId_createdAt_idx" ON "TimeComparison"("organizationId", "createdAt");
ALTER TABLE "TimeComparison" ADD CONSTRAINT "TimeComparison_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "TimeComparisonBaselineEntry" (
    "id" TEXT NOT NULL,
    "comparisonId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "workDate" TIMESTAMP(3) NOT NULL,
    "hours" DOUBLE PRECISION NOT NULL,
    "taskTitle" TEXT NOT NULL,
    "taskList" TEXT,
    "category" TEXT NOT NULL,
    "personName" TEXT,
    "note" TEXT,
    "importBatchId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TimeComparisonBaselineEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TimeComparisonBaselineEntry_comparisonId_idx" ON "TimeComparisonBaselineEntry"("comparisonId");
ALTER TABLE "TimeComparisonBaselineEntry" ADD CONSTRAINT "TimeComparisonBaselineEntry_comparisonId_fkey" FOREIGN KEY ("comparisonId") REFERENCES "TimeComparison"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Un rapport figé ne change plus ; ses heures témoins non plus.
CREATE FUNCTION "TimeComparison_frozen_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD."status" = 'FROZEN' THEN
    RAISE EXCEPTION 'TimeComparison is frozen';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."status" = 'FROZEN' THEN
    RAISE EXCEPTION 'TimeComparison is frozen';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "TimeComparison_frozen_guard"
BEFORE UPDATE OR DELETE ON "TimeComparison"
FOR EACH ROW EXECUTE FUNCTION "TimeComparison_frozen_guard"();

CREATE FUNCTION "TimeComparisonBaselineEntry_frozen_guard"() RETURNS trigger AS $$
DECLARE parent_status "TimeComparisonStatus";
BEGIN
  SELECT "status" INTO parent_status FROM "TimeComparison"
   WHERE "id" = COALESCE(NEW."comparisonId", OLD."comparisonId");
  IF parent_status = 'FROZEN' THEN
    RAISE EXCEPTION 'TimeComparison is frozen';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "TimeComparisonBaselineEntry_frozen_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "TimeComparisonBaselineEntry"
FOR EACH ROW EXECUTE FUNCTION "TimeComparisonBaselineEntry_frozen_guard"();

-- Journal à écriture unique de toutes les saisies d'heures sur les tâches.
CREATE TABLE "TaskTimeEntryHistory" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "entryId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "projectId" TEXT,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TaskTimeEntryHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TaskTimeEntryHistory_taskId_occurredAt_idx" ON "TaskTimeEntryHistory"("taskId", "occurredAt");
CREATE INDEX "TaskTimeEntryHistory_projectId_occurredAt_idx" ON "TaskTimeEntryHistory"("projectId", "occurredAt");

CREATE FUNCTION "TaskTimeEntry_history"() RETURNS trigger AS $$
DECLARE pid TEXT;
BEGIN
  -- La purge de fin de pilote efface aussi ce journal : elle n'y laisse aucune trace.
  IF current_setting('coro.purge_in_progress', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  -- Projet de la tâche ; si la tâche vient d'être supprimée (cascade), celui déjà journalisé.
  SELECT "projectId" INTO pid FROM "ProjectTask" WHERE "id" = COALESCE(NEW."taskId", OLD."taskId");
  IF pid IS NULL THEN
    SELECT "projectId" INTO pid FROM "TaskTimeEntryHistory"
     WHERE "entryId" = COALESCE(NEW."id", OLD."id") AND "projectId" IS NOT NULL LIMIT 1;
  END IF;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO "TaskTimeEntryHistory" ("entryId", "taskId", "projectId", "organizationId", "userId", "operation", "after")
    VALUES (NEW."id", NEW."taskId", pid, NEW."organizationId", NEW."userId", 'INSERT', to_jsonb(NEW));
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF to_jsonb(NEW) - 'updatedAt' IS DISTINCT FROM to_jsonb(OLD) - 'updatedAt' THEN
      INSERT INTO "TaskTimeEntryHistory" ("entryId", "taskId", "projectId", "organizationId", "userId", "operation", "before", "after")
      VALUES (NEW."id", NEW."taskId", pid, NEW."organizationId", NEW."userId", 'UPDATE', to_jsonb(OLD), to_jsonb(NEW));
    END IF;
    RETURN NEW;
  ELSE
    INSERT INTO "TaskTimeEntryHistory" ("entryId", "taskId", "projectId", "organizationId", "userId", "operation", "before")
    VALUES (OLD."id", OLD."taskId", pid, OLD."organizationId", OLD."userId", 'DELETE', to_jsonb(OLD));
    RETURN OLD;
  END IF;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "TaskTimeEntry_history"
AFTER INSERT OR UPDATE OR DELETE ON "TaskTimeEntry"
FOR EACH ROW EXECUTE FUNCTION "TaskTimeEntry_history"();

CREATE FUNCTION "TaskTimeEntryHistory_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'TaskTimeEntryHistory is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "TaskTimeEntryHistory_append_only"
BEFORE UPDATE OR DELETE ON "TaskTimeEntryHistory"
FOR EACH ROW EXECUTE FUNCTION "TaskTimeEntryHistory_append_only"();

-- Minutes actives (une ligne par conseiller, projet et minute).
CREATE TABLE "ProjectActiveMinute" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "minute" TIMESTAMP(3) NOT NULL,
    "surface" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProjectActiveMinute_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProjectActiveMinute_userId_projectId_minute_key" ON "ProjectActiveMinute"("userId", "projectId", "minute");
CREATE INDEX "ProjectActiveMinute_projectId_minute_idx" ON "ProjectActiveMinute"("projectId", "minute");
