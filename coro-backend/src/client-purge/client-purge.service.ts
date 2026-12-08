import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

/**
 * Purge d'une fiche client en fin de pilote (décision du 8 déc. 2026).
 *
 * Le périmètre est calculé à partir du schéma réel de la base (clés étrangères
 * et colonnes « xxxId »), pas d'une liste maintenue à la main : une nouvelle
 * table rattachée au client est purgée d'office. La purge se fait en tout-ou-rien
 * dans une transaction ; l'aperçu rejoue exactement la même suppression puis
 * l'annule, ce qui prouve d'avance qu'elle passera. Les objets du stockage sont
 * supprimés après la validation de la transaction, puis l'attestation est scellée.
 */

type Tx = Prisma.TransactionClient;

type ForeignKey = {
  child: string;
  childColumn: string;
  parent: string;
  parentColumn: string;
  onDelete: string; // a = no action, r = restrict, c = cascade, n = set null, d = set default
};

type SchemaMap = {
  tables: Set<string>;
  columns: Map<string, Map<string, string>>; // table → (colonne → type)
  primaryKey: Map<string, string>; // tables à clé primaire sur une seule colonne
  foreignKeys: ForeignKey[];
};

/** Périmètre : un projet (mandat) ou une fiche client entière. */
export type PurgeScope = 'PROJECT' | 'CLIENT';

export type PurgeRequest = {
  scope: PurgeScope;
  organizationId: string;
  id: string;
};

type PurgeTarget = {
  scope: PurgeScope;
  organizationId: string;
  clientId: string;
  clientName: string;
  projectId: string | null;
  projectName: string | null;
  /** Nom à saisir pour confirmer : nom du projet ou de la fiche client. */
  label: string;
};

export type PurgePlan = {
  scope: PurgeScope;
  organizationId: string;
  clientId: string;
  clientName: string;
  projectId: string | null;
  projectName: string | null;
  tableCounts: Record<string, number>;
  totalRows: number;
  storageKeys: string[];
  /** Tables à écriture unique (journaux de preuve) purgées avec désactivation contrôlée de leur garde. */
  protectedTables: string[];
  blockers: string[];
};

export type PurgeActor = { userId: string };

/** Tables jamais purgées : preuves de la purge elle-même et journaux de plateforme. */
const EXCLUDED_TABLES = new Set([
  '_prisma_migrations',
  'ClientPurgeAttestation',
  'Organization',
  'User',
]);

const DEFAULT_BACKUP_RETENTION_DAYS = 8;

const quote = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;

class DryRunRollback extends Error {
  constructor(readonly plan: PurgePlan) {
    super('DRY_RUN_ROLLBACK');
  }
}

@Injectable()
export class ClientPurgeService {
  private readonly logger = new Logger(ClientPurgeService.name);
  private schema: SchemaMap | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AdminAuditService,
  ) {}

  /** Inventaire + répétition complète de la suppression, annulée à la fin. */
  async preview(request: PurgeRequest): Promise<PurgePlan> {
    const target = await this.loadTarget(request);
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const plan = await this.buildPlan(tx, target);
          if (!plan.blockers.length) await this.deleteRows(tx, plan);
          throw new DryRunRollback(plan);
        },
        { timeout: 120_000, maxWait: 10_000 },
      );
    } catch (error: unknown) {
      if (error instanceof DryRunRollback) return error.plan;
      if (error instanceof PurgeBlocked) return error.plan;
      throw error;
    }
    throw new Error('CLIENT_PURGE_PREVIEW_DID_NOT_ROLL_BACK');
  }

  async purge(
    request: PurgeRequest,
    actor: PurgeActor,
    input: { confirmName?: string; reason?: string },
  ) {
    const reason = this.audit.normalizeReason(input.reason, true)!;
    const target = await this.loadTarget(request);
    const { organizationId } = target;
    if ((input.confirmName ?? '').trim() !== target.label.trim()) {
      throw new BadRequestException(
        target.scope === 'PROJECT'
          ? 'Confirmation refusée : saisir exactement le nom du projet.'
          : 'Confirmation refusée : saisir exactement le nom de la fiche client.',
      );
    }
    const requester = await this.prisma.user.findUnique({
      where: { id: actor.userId },
      select: { firstName: true, lastName: true },
    });
    const requestedByName =
      `${requester?.firstName ?? ''} ${requester?.lastName ?? ''}`.trim() ||
      actor.userId;
    const backupsExpireBy = new Date(
      Date.now() + this.backupRetentionDays() * 24 * 60 * 60 * 1000,
    );

    let plan: PurgePlan;
    let attestationId: string;
    try {
      ({ plan, attestationId } = await this.prisma.$transaction(
        async (tx) => {
          const built = await this.buildPlan(tx, target);
          if (built.blockers.length) throw new PurgeBlocked(built);
          await this.deleteRows(tx, built);
          const attestation = await tx.clientPurgeAttestation.create({
            data: {
              organizationId,
              scope: target.scope,
              clientId: target.clientId,
              clientName: target.clientName,
              projectId: target.projectId,
              projectName: target.projectName,
              requestedById: actor.userId,
              requestedByName,
              reason,
              tableCounts: built.tableCounts,
              totalRows: built.totalRows,
              storageReferences: built.storageKeys.length,
              protectedTables: built.protectedTables,
              backupsExpireBy,
            },
          });
          await this.audit.record(tx, {
            actorUserId: actor.userId,
            action:
              target.scope === 'PROJECT' ? 'PROJECT_PURGED' : 'CLIENT_PURGED',
            targetType: 'ClientPurgeAttestation',
            targetId: attestation.id,
            targetLabel: target.label,
            organizationId,
            reason,
            afterData: {
              totalRows: built.totalRows,
              storageReferences: built.storageKeys.length,
            },
          });
          return { plan: built, attestationId: attestation.id };
        },
        { timeout: 300_000, maxWait: 10_000 },
      ));
    } catch (error: unknown) {
      if (error instanceof PurgeBlocked) {
        throw new ConflictException({
          message: 'Purge impossible : des données bloquent la suppression.',
          blockers: error.plan.blockers,
        });
      }
      throw error;
    }

    return this.finishStorage(attestationId, plan.storageKeys);
  }

  /** Reprise de la suppression du stockage si elle a été interrompue. */
  async resumeStorage(attestationId: string) {
    const attestation = await this.prisma.clientPurgeAttestation.findUnique({
      where: { id: attestationId },
    });
    if (!attestation) throw new NotFoundException('Attestation introuvable.');
    if (attestation.status === 'SEALED') return attestation;
    const failures =
      (attestation.storageFailures as Array<{ key: string }> | null) ?? [];
    return this.finishStorage(
      attestationId,
      failures.map((failure) => failure.key),
      {
        deleted: attestation.storageDeleted,
        absent: attestation.storageAbsent,
      },
    );
  }

  async list(organizationId?: string) {
    return this.prisma.clientPurgeAttestation.findMany({
      where: organizationId ? { organizationId } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { organization: { select: { name: true } } },
    });
  }

  async get(attestationId: string) {
    const attestation = await this.prisma.clientPurgeAttestation.findUnique({
      where: { id: attestationId },
      include: { organization: { select: { name: true } } },
    });
    if (!attestation) throw new NotFoundException('Attestation introuvable.');
    return attestation;
  }

  // ── Calcul du périmètre ──────────────────────────────────────────────────

  private async loadTarget(request: PurgeRequest): Promise<PurgeTarget> {
    const { scope, organizationId, id } = request;
    if (scope === 'PROJECT') {
      const project = await this.prisma.project.findFirst({
        where: { id, organizationId },
        select: {
          id: true,
          name: true,
          clientId: true,
          client: { select: { name: true } },
        },
      });
      if (!project)
        throw new NotFoundException(
          'Projet introuvable dans cette organisation.',
        );
      return {
        scope,
        organizationId,
        clientId: project.clientId ?? '',
        clientName: project.client?.name ?? '',
        projectId: project.id,
        projectName: project.name,
        label: project.name,
      };
    }
    const client = await this.prisma.client.findFirst({
      where: { id, organizationId },
      select: { id: true, name: true },
    });
    if (!client)
      throw new NotFoundException(
        'Fiche client introuvable dans cette organisation.',
      );
    return {
      scope,
      organizationId,
      clientId: client.id,
      clientName: client.name,
      projectId: null,
      projectName: null,
      label: client.name,
    };
  }

  private backupRetentionDays(): number {
    const value = Number(process.env.PURGE_BACKUP_RETENTION_DAYS);
    return Number.isInteger(value) && value > 0
      ? value
      : DEFAULT_BACKUP_RETENTION_DAYS;
  }

  private async loadSchema(tx: Tx): Promise<SchemaMap> {
    if (this.schema) return this.schema;
    const tableRows = await tx.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`;
    const columnRows = await tx.$queryRaw<
      Array<{ table_name: string; column_name: string; udt_name: string }>
    >`
      SELECT table_name, column_name, udt_name FROM information_schema.columns
      WHERE table_schema = current_schema()`;
    const keyRows = await tx.$queryRaw<
      Array<{
        contype: string;
        child: string;
        child_columns: string[];
        parent: string | null;
        parent_columns: string[] | null;
        confdeltype: string;
      }>
    >`
      SELECT c.contype::text AS contype,
             cl.relname AS child,
             ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(n, i)
                   JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n
                   ORDER BY k.i) AS child_columns,
             pl.relname AS parent,
             CASE WHEN c.confkey IS NULL THEN NULL ELSE
               ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(n, i)
                     JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.n
                     ORDER BY k.i) END AS parent_columns,
             c.confdeltype::text AS confdeltype
      FROM pg_constraint c
      JOIN pg_class cl ON cl.oid = c.conrelid
      JOIN pg_namespace ns ON ns.oid = cl.relnamespace AND ns.nspname = current_schema()
      LEFT JOIN pg_class pl ON pl.oid = c.confrelid
      WHERE c.contype IN ('p', 'f')`;

    const tables = new Set(tableRows.map((row) => row.table_name));
    const columns = new Map<string, Map<string, string>>();
    for (const row of columnRows) {
      if (!columns.has(row.table_name)) columns.set(row.table_name, new Map());
      columns.get(row.table_name)!.set(row.column_name, row.udt_name);
    }
    const primaryKey = new Map<string, string>();
    const foreignKeys: ForeignKey[] = [];
    for (const row of keyRows) {
      if (row.contype === 'p' && row.child_columns.length === 1) {
        primaryKey.set(row.child, row.child_columns[0]);
      }
      if (
        row.contype === 'f' &&
        row.parent &&
        row.child_columns.length === 1 &&
        row.parent_columns?.length === 1
      ) {
        foreignKeys.push({
          child: row.child,
          childColumn: row.child_columns[0],
          parent: row.parent,
          parentColumn: row.parent_columns[0],
          onDelete: row.confdeltype,
        });
      }
    }
    this.schema = { tables, columns, primaryKey, foreignKeys };
    return this.schema;
  }

  private async buildPlan(tx: Tx, target: PurgeTarget): Promise<PurgePlan> {
    const schema = await this.loadSchema(tx);
    const { organizationId } = target;
    // Colonnes qui désignent la cible : clientId (fiche client) ou projectId (projet).
    const seedTable = target.scope === 'PROJECT' ? 'Project' : 'Client';
    const seedColumn = target.scope === 'PROJECT' ? 'projectId' : 'clientId';
    const seedId =
      target.scope === 'PROJECT' ? target.projectId! : target.clientId;
    const expected: Array<[string, string]> = [
      ['organizationId', organizationId],
    ];
    if (target.clientId) expected.push(['clientId', target.clientId]);
    if (target.scope === 'PROJECT')
      expected.push(['projectId', target.projectId!]);
    await tx.$executeRawUnsafe(
      'CREATE TEMP TABLE IF NOT EXISTS coro_purge_rows (tbl text NOT NULL, id text NOT NULL, PRIMARY KEY (tbl, id)) ON COMMIT DROP',
    );
    await tx.$executeRawUnsafe('TRUNCATE coro_purge_rows');

    const candidates = [...schema.tables].filter(
      (table) => !EXCLUDED_TABLES.has(table) && schema.primaryKey.has(table),
    );
    const collect = async (
      table: string,
      whereSql: string,
      values: unknown[],
    ) => {
      const pk = schema.primaryKey.get(table)!;
      return tx.$executeRawUnsafe(
        `INSERT INTO coro_purge_rows (tbl, id)
         SELECT $1, ${quote(pk)}::text FROM ${quote(table)} WHERE ${whereSql}
         ON CONFLICT DO NOTHING`,
        table,
        ...values,
      );
    };

    // 1. Point de départ : la cible et toute ligne qui la nomme (clientId ou projectId).
    await collect(seedTable, `${quote('id')} = $2`, [seedId]);
    for (const table of candidates) {
      if (
        schema.columns.get(table)?.get(seedColumn) === 'text' &&
        table !== seedTable
      ) {
        await collect(table, `${quote(seedColumn)} = $2`, [seedId]);
      }
    }

    // 2. Fermeture : lignes qui référencent une ligne déjà retenue, par clé
    //    étrangère ou par convention de nommage (« projectId » → Project).
    const edges: Array<{
      child: string;
      column: string;
      parent: string;
      setNull: boolean;
    }> = [];
    const seen = new Set<string>();
    for (const fk of schema.foreignKeys) {
      if (EXCLUDED_TABLES.has(fk.child) || !schema.primaryKey.has(fk.child))
        continue;
      if (schema.primaryKey.get(fk.parent) !== fk.parentColumn) continue;
      edges.push({
        child: fk.child,
        column: fk.childColumn,
        parent: fk.parent,
        setNull: fk.onDelete === 'n' || fk.onDelete === 'd',
      });
      seen.add(`${fk.child}.${fk.childColumn}`);
    }
    for (const table of candidates) {
      for (const [column, type] of schema.columns.get(table) ?? []) {
        if (
          type !== 'text' ||
          !column.endsWith('Id') ||
          seen.has(`${table}.${column}`)
        )
          continue;
        const parent = column
          .slice(0, -2)
          .replace(/^./, (c) => c.toUpperCase());
        if (
          schema.primaryKey.get(parent) === 'id' &&
          !EXCLUDED_TABLES.has(parent)
        ) {
          edges.push({ child: table, column, parent, setNull: false });
        }
      }
    }
    for (let pass = 0; pass < 50; pass++) {
      let added = 0;
      for (const edge of edges) {
        const owned = this.ownershipFilter(
          schema,
          edge.child,
          expected,
          edge.setNull,
        );
        added += await collect(
          edge.child,
          `${quote(edge.column)}::text IN (SELECT id FROM coro_purge_rows WHERE tbl = $2)${owned}`,
          [edge.parent],
        );
      }
      if (!added) break;
    }

    // 3. Inventaire et garde-fous : rien d'une autre organisation ou d'un autre client.
    const countRows = await tx.$queryRawUnsafe<
      Array<{ tbl: string; n: bigint }>
    >(
      'SELECT tbl, count(*)::bigint AS n FROM coro_purge_rows GROUP BY tbl ORDER BY tbl',
    );
    const tableCounts: Record<string, number> = {};
    for (const row of countRows) tableCounts[row.tbl] = Number(row.n);
    const blockers: string[] = [];
    for (const table of Object.keys(tableCounts)) {
      const columns = schema.columns.get(table)!;
      const pk = schema.primaryKey.get(table)!;
      const checks = expected.filter(
        ([column]) => columns.get(column) === 'text',
      );
      for (const [column, value] of checks) {
        const [{ n }] = await tx.$queryRawUnsafe<Array<{ n: bigint }>>(
          `SELECT count(*)::bigint AS n FROM ${quote(table)}
           WHERE ${quote(pk)}::text IN (SELECT id FROM coro_purge_rows WHERE tbl = $1)
             AND ${quote(column)} IS NOT NULL AND ${quote(column)} <> $2`,
          table,
          value,
        );
        if (Number(n) > 0) {
          const owner =
            column === 'projectId'
              ? 'projet'
              : column === 'clientId'
                ? 'client'
                : 'organisme';
          blockers.push(
            `${table} : ${Number(n)} ligne(s) rattachée(s) à un autre ${owner}`,
          );
        }
      }
    }

    const storageKeys = await this.collectStorageKeys(
      tx,
      schema,
      Object.keys(tableCounts),
    );
    return {
      scope: target.scope,
      organizationId,
      clientId: target.clientId,
      clientName: target.clientName,
      projectId: target.projectId,
      projectName: target.projectName,
      tableCounts,
      totalRows: Object.values(tableCounts).reduce((sum, n) => sum + n, 0),
      storageKeys,
      protectedTables: [],
      blockers,
    };
  }

  /**
   * Une ligne liée par une clé « SET NULL » (lien facultatif) n'est retenue que si
   * elle n'appartient pas à un autre organisme ou client : sinon elle est conservée
   * et la base efface seulement le lien.
   */
  private ownershipFilter(
    schema: SchemaMap,
    table: string,
    expected: Array<[string, string]>,
    setNull: boolean,
  ): string {
    if (!setNull) return '';
    const columns = schema.columns.get(table)!;
    const literal = (value: string) => `'${value.replace(/'/g, "''")}'`;
    const parts = expected
      .filter(([column]) => columns.get(column) === 'text')
      .map(
        ([column, value]) =>
          `(${quote(column)} IS NULL OR ${quote(column)} = ${literal(value)})`,
      );
    return parts.length ? ` AND ${parts.join(' AND ')}` : '';
  }

  private async collectStorageKeys(
    tx: Tx,
    schema: SchemaMap,
    tables: string[],
  ) {
    const keys = new Set<string>();
    const urlPattern =
      /https?:\/\/[^\s"'<>\\]+|coro-private:v1:[A-Za-z0-9_-]+/g;
    const scan = (value: unknown, column: string | null) => {
      if (typeof value === 'string') {
        for (const match of value.match(urlPattern) ?? []) {
          const key = this.storage.storageKeyFromReference(match);
          if (key) keys.add(key);
        }
        if (column && /(key|path)$/i.test(column)) {
          const key = this.storage.storageKeyFromReference(value);
          if (key) keys.add(key);
        }
      } else if (Array.isArray(value)) {
        for (const item of value) scan(item, column);
      } else if (value && typeof value === 'object') {
        for (const [name, item] of Object.entries(value)) scan(item, name);
      }
    };
    for (const table of tables) {
      const pk = schema.primaryKey.get(table)!;
      const rows = await tx.$queryRawUnsafe<
        Array<{ row: Record<string, unknown> }>
      >(
        `SELECT to_jsonb(t) AS row FROM ${quote(table)} t
         WHERE ${quote(pk)}::text IN (SELECT id FROM coro_purge_rows WHERE tbl = $1)`,
        table,
      );
      for (const { row } of rows) scan(row, null);
    }
    return [...keys].sort();
  }

  // ── Suppression ─────────────────────────────────────────────────────────

  /**
   * Passes successives : une table refusée par une clé étrangère est reprise à la
   * passe suivante. Une table à écriture unique (déclencheur « append-only ») est
   * purgée en désactivant ses déclencheurs utilisateur le temps du DELETE, dans la
   * même transaction : le verrou exclusif empêche toute autre session d'écrire
   * pendant ce temps, et la réactivation est validée avec le reste.
   */
  private async deleteRows(tx: Tx, plan: PurgePlan) {
    const schema = await this.loadSchema(tx);
    const guarded = new Set(
      (
        await tx.$queryRaw<Array<{ relname: string }>>`
          SELECT DISTINCT c.relname FROM pg_trigger t
          JOIN pg_class c ON c.oid = t.tgrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = current_schema()
          WHERE NOT t.tgisinternal`
      ).map((row) => row.relname),
    );
    // Les journaux tenus par déclencheur (ex. heures saisies) n'écrivent rien pendant la purge.
    await tx.$executeRawUnsafe(
      "SELECT set_config('coro.purge_in_progress', 'on', true)",
    );
    const bypass = new Set<string>();
    let remaining = Object.keys(plan.tableCounts);
    const lastErrors = new Map<string, string>();
    for (let pass = 0; remaining.length && pass < 100; pass++) {
      const next: string[] = [];
      for (const table of remaining) {
        const pk = schema.primaryKey.get(table)!;
        const attempt = async (disableTriggers: boolean) => {
          await tx.$executeRawUnsafe('SAVEPOINT coro_purge_step');
          try {
            if (disableTriggers)
              await tx.$executeRawUnsafe(
                `ALTER TABLE ${quote(table)} DISABLE TRIGGER USER`,
              );
            await tx.$executeRawUnsafe(
              `DELETE FROM ${quote(table)}
               WHERE ${quote(pk)}::text IN (SELECT id FROM coro_purge_rows WHERE tbl = $1)`,
              table,
            );
            if (disableTriggers)
              await tx.$executeRawUnsafe(
                `ALTER TABLE ${quote(table)} ENABLE TRIGGER USER`,
              );
            await tx.$executeRawUnsafe('RELEASE SAVEPOINT coro_purge_step');
            return true;
          } catch (error: unknown) {
            await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT coro_purge_step');
            lastErrors.set(
              table,
              error instanceof Error ? error.message : String(error),
            );
            return false;
          }
        };
        let done = await attempt(bypass.has(table));
        if (!done && !bypass.has(table) && guarded.has(table)) {
          done = await attempt(true);
          if (done) bypass.add(table);
          else if (
            /append-only|immutable|protect|sealed|no_delete|reject/i.test(
              lastErrors.get(table) ?? '',
            )
          )
            bypass.add(table);
        }
        if (!done) next.push(table);
      }
      if (next.length === remaining.length) break;
      remaining = next;
    }
    plan.protectedTables = [...bypass].sort();
    if (remaining.length) {
      plan.blockers.push(
        ...remaining.map((table) => {
          const message =
            (lastErrors.get(table) ?? '').split('\n').filter(Boolean).pop() ??
            '';
          return `${table} : suppression refusée par la base (${message.slice(0, 200)})`;
        }),
      );
      throw new PurgeBlocked(plan);
    }
  }

  // ── Stockage et attestation ──────────────────────────────────────────────

  private async finishStorage(
    attestationId: string,
    keys: string[],
    previous: { deleted: number; absent: number } = { deleted: 0, absent: 0 },
  ) {
    let deleted = previous.deleted;
    let absent = previous.absent;
    const failures: Array<{ key: string; error: string }> = [];
    for (const key of keys) {
      try {
        const outcome = await this.storage.deleteStoredObject(key);
        if (outcome === 'deleted') deleted++;
        else absent++;
      } catch (error: unknown) {
        failures.push({
          key,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    if (failures.length) {
      this.logger.warn(
        `Purge ${attestationId} : ${failures.length} objet(s) à reprendre.`,
      );
      return this.prisma.clientPurgeAttestation.update({
        where: { id: attestationId },
        data: {
          storageDeleted: deleted,
          storageAbsent: absent,
          storageFailures: failures,
        },
      });
    }
    const current = await this.prisma.clientPurgeAttestation.findUniqueOrThrow({
      where: { id: attestationId },
    });
    const sealedAt = new Date();
    const sha256 = crypto
      .createHash('sha256')
      .update(
        canonicalJson({
          id: current.id,
          organizationId: current.organizationId,
          scope: current.scope,
          clientId: current.clientId,
          clientName: current.clientName,
          projectId: current.projectId,
          projectName: current.projectName,
          requestedById: current.requestedById,
          reason: current.reason,
          tableCounts: current.tableCounts,
          totalRows: current.totalRows,
          storageReferences: current.storageReferences,
          protectedTables: current.protectedTables ?? [],
          storageDeleted: deleted,
          storageAbsent: absent,
          backupsExpireBy: current.backupsExpireBy.toISOString(),
          createdAt: current.createdAt.toISOString(),
          sealedAt: sealedAt.toISOString(),
        }),
      )
      .digest('hex');
    return this.prisma.clientPurgeAttestation.update({
      where: { id: attestationId },
      data: {
        storageDeleted: deleted,
        storageAbsent: absent,
        storageFailures: Prisma.DbNull,
        status: 'SEALED',
        sealedAt,
        sha256,
      },
    });
  }
}

class PurgeBlocked extends Error {
  constructor(readonly plan: PurgePlan) {
    super('CLIENT_PURGE_BLOCKED');
  }
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}
