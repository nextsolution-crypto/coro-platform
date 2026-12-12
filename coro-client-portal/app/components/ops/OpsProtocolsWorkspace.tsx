"use client";
/**
 * CORO Ops — éditeur de protocoles (lot 1b).
 * Fichier partagé : copie identique de coro-frontend/components/ops/ (garder les deux pareils).
 * Le schéma est disposé automatiquement (colonne = ordre, ligne = rôle).
 * On modifie par le panneau de droite et « Insérer après », ou au glisser-
 * déposer : une étape posée sur une autre se place après elle, posée sur un
 * couloir change de rôle ; la poignée ● relie une étape à une autre.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";

export type OpsIO = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- réponses JSON de l'API
  get: (path: string) => Promise<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- réponses JSON de l'API
  post: (path: string, body?: unknown) => Promise<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- réponses JSON de l'API
  put: (path: string, body: unknown) => Promise<any>;
};
type Side = "firm" | "client";

type Prereq = { stepId: string; when?: "YES" | "NO" };
type Step = {
  id: string;
  kind: "TASK" | "CONDITION" | "WAIT";
  lane: string;
  title: string;
  titleEN?: string;
  textEN?: string;
  text?: string;
  origin: { type: "PLAN" | "LIBRARY" | "EDITOR"; procedureCode?: string; roleCode?: string; stepIds?: string[] };
  after: Prereq[];
  ackSeconds?: number | null;
  escalation?: string[];
  condition?: { predicate: string; roleCode?: string; minimum?: number };
  wait?: { mode: "MANUAL" | "DURATION"; seconds?: number; reminderSeconds?: number };
  originFloorFirst?: boolean;
};
type Definition = { schema: number; lanes: Array<{ roleCode: string; label: string; labelEN?: string }>; steps: Step[] };

type Json = unknown;
type ProtocolRow = {
  id: string;
  name: string;
  active: { versionNumber: number } | null;
  open: { versionNumber: number; status: string } | null;
  planChanged: boolean;
  missingEnglish?: boolean;
};
type Overview = { engine: { clientName: string; enabled: boolean; changedAt: string | null } | null; plan: Json | null; generatable: Array<{ incidentType: string; name: string }>; protocols: ProtocolRow[] };
type VersionView = { id: string; versionNumber: number; status: string; definition: Definition; editors: Array<{ type: string; id: string }>; lockVersion: number };
type Detail = {
  id: string;
  name: string;
  triggerKind: string;
  triggerConfig: { frequency?: string; weekdays?: number[]; dayOfMonth?: number; time?: string; eventType?: string; floor?: string } | null;
  triggerLabel: string;
  eventTypes: Array<{ type: string; label: string }>;
  active: VersionView | null;
  open: VersionView | null;
  history: Array<{ id: string; versionNumber: number; status: string; createdAt: string; decidedAt: string | null; decisionNote: string | null }>;
  audit: Array<{ id: string; action: string; actorType: string; actorLabel: string | null; createdAt: string }>;
};

const RED = "#C0392B";
const DARK = "#2C3E50";
const MUTED = "#6C757D";
const LINE = "#DEE2E6";
const SYSTEM = "SYSTEM";

const ROLES: Array<[string, string]> = [
  ["ROLE-CU", "Coordonnateur d’urgence"],
  ["ROLE-AS", "Agent de sécurité"],
  ["ROLE-EPI", "Équipe de première intervention"],
  ["ROLE-RM", "Responsable mécanique du bâtiment"],
  ["ROLE-RPR", "Responsable du point de rassemblement"],
  ["ROLE-SS", "Surveillant de sortie"],
  ["ROLE-BRI", "Brigadier"],
  ["ROLE-RS", "Responsable de secteur"],
  ["ROLE-CHE", "Chercheurs"],
  ["ROLE-ACC", "Accompagnateur (aide à l’évacuation)"],
];
const ROLE_LABEL = Object.fromEntries(ROLES);
const PREDICATES: Array<[string, string]> = [
  ["IS_EXERCISE", "S’agit-il d’un exercice ?"],
  ["ORIGIN_FLOOR_KNOWN", "L’étage d’origine est-il connu ?"],
  ["ALARM_STAGE_GENERAL", "Est-ce l’alarme générale ?"],
  ["ROLE_PRESENT", "Un intervenant de ce rôle est-il présent ?"],
  ["OCCUPANTS_AT_LEAST", "Y a-t-il au moins N personnes présentes ?"],
  ["OUTSIDE_BUSINESS_HOURS", "Est-ce en dehors des heures ouvrables ?"],
];
const ESCALATIONS: Array<[string, string]> = [
  ["ALTERNATE", "Suppléant présent (Sentinelle)"],
  ["OPERATOR", "Opérateur du poste de sécurité"],
  ["BUILDING_MANAGER", "Responsable du bâtiment"],
];
const ACK_CHOICES = [30, 60, 120, 180, 300, 600, 900, 1800];
const STATUS: Record<string, [string, string, string]> = {
  DRAFT: ["Brouillon", "#FDEDEC", "#A93226"],
  SUBMITTED: ["À approuver", "#FFF4E0", "#8A5300"],
  APPROVED: ["En service", "#E8F5E9", "#1E6B34"],
  SUPERSEDED: ["Remplacée", "#F1F3F5", "#495057"],
  REJECTED: ["Refusée", "#F1F3F5", "#495057"],
};
const AUDIT: Record<string, string> = {
  GENERATED_FROM_PLAN: "Généré à partir du plan approuvé",
  REGENERATED_FROM_PLAN: "Régénéré à partir du plan",
  CREATED: "Protocole créé",
  RENAMED: "Renommé",
  ARCHIVED: "Archivé",
  DRAFT_OPENED: "Nouvelle version ouverte",
  DRAFT_SAVED: "Brouillon enregistré",
  SUBMISSION_WITHDRAWN_BY_EDIT: "Modifié après soumission (retour en brouillon)",
  SUBMITTED: "Soumis pour approbation",
  APPROVED: "Approuvé — mis en service",
  REJECTED: "Refusé",
  DRAFT_ABANDONED: "Brouillon abandonné",
  TRIGGER_CHANGED: "Déclencheur modifié",
  LAUNCHED: "Routine lancée",
  ENGINE_ENABLED: "Exécution des protocoles activée pour le client",
  ENGINE_DISABLED: "Exécution des protocoles désactivée pour le client",
};
const TRIGGERS: Record<string, string> = { INCIDENT_TYPE: "Type d’incident", SCHEDULE: "Horaire", EVENT: "Événement du bâtiment", MANUAL: "Manuel" };

const COL_W = 176;
const NODE_W = 150;
const NODE_H = 86;
const LANE_H = 104;
const LABEL_W = 150;

function minutes(seconds: number) {
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 6) / 10} min`.replace(".", ",");
}

/** Même disposition que le serveur (ops-definition.ts › layoutDefinition). */
export function layoutSteps(def: Definition) {
  const byId = new Map(def.steps.map((s) => [s.id, s]));
  const indegree = new Map(def.steps.map((s) => [s.id, s.after.length]));
  const children = new Map<string, string[]>();
  for (const s of def.steps) for (const p of s.after) children.set(p.stepId, [...(children.get(p.stepId) ?? []), s.id]);
  const queue = def.steps.filter((s) => s.after.length === 0).map((s) => s.id);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const c of children.get(id) ?? []) {
      indegree.set(c, (indegree.get(c) ?? 0) - 1);
      if (indegree.get(c) === 0) queue.push(c);
    }
  }
  const cycle = order.length !== def.steps.length;
  const lanes = [...def.lanes];
  if (def.steps.some((s) => s.lane === SYSTEM) && !lanes.some((l) => l.roleCode === SYSTEM)) lanes.unshift({ roleCode: SYSTEM, label: "Conditions et attentes" });
  for (const s of def.steps) if (!lanes.some((l) => l.roleCode === s.lane)) lanes.push({ roleCode: s.lane, label: ROLE_LABEL[s.lane] ?? s.lane });
  const laneIndex = new Map(lanes.map((l, i) => [l.roleCode, i]));
  const occupied = new Set<string>();
  const pos: Record<string, { lane: number; column: number }> = {};
  let columns = 1;
  for (const id of cycle ? def.steps.map((s) => s.id) : order) {
    const step = byId.get(id)!;
    let column = 0;
    if (!cycle) for (const p of step.after) column = Math.max(column, (pos[p.stepId]?.column ?? 0) + 1);
    const lane = laneIndex.get(step.lane) ?? 0;
    while (occupied.has(`${lane}:${column}`)) column += 1;
    occupied.add(`${lane}:${column}`);
    pos[id] = { lane, column };
    columns = Math.max(columns, column + 1);
  }
  return { lanes, pos, columns, cycle };
}

function newId(def: Definition) {
  let n = def.steps.length + 1;
  while (def.steps.some((s) => s.id === `ajout_${n}`)) n += 1;
  return `ajout_${n}`;
}

/** Insère une étape juste après `anchor` : ce qui suivait l'ancre suit la nouvelle étape. */
function insertAfter(def: Definition, anchorId: string, kind: Step["kind"]): { def: Definition; id: string } {
  const anchor = def.steps.find((s) => s.id === anchorId)!;
  const id = newId(def);
  const lane = kind === "TASK" ? (anchor.lane === SYSTEM ? def.lanes[0]?.roleCode ?? "ROLE-CU" : anchor.lane) : SYSTEM;
  const fromCondition = anchor.kind === "CONDITION";
  const step: Step = {
    id,
    kind,
    lane,
    title: kind === "TASK" ? "Nouvelle étape" : kind === "CONDITION" ? "S’agit-il d’un exercice ?" : "Attendre une confirmation",
    origin: { type: "EDITOR" },
    after: [{ stepId: anchorId, ...(fromCondition ? { when: "YES" as const } : {}) }],
    ...(kind === "TASK" ? { ackSeconds: null, escalation: [] } : {}),
    ...(kind === "CONDITION" ? { condition: { predicate: "IS_EXERCISE" } } : {}),
    ...(kind === "WAIT" ? { wait: { mode: "MANUAL" as const, reminderSeconds: 900 } } : {}),
  };
  const steps = def.steps.map((s) => {
    if (fromCondition) return s; // après une condition : on ajoute une branche, on ne déplace rien
    if (!s.after.some((p) => p.stepId === anchorId)) return s;
    return { ...s, after: s.after.map((p) => (p.stepId === anchorId ? { stepId: id, ...(kind === "CONDITION" ? { when: "YES" as const } : {}) } : p)) };
  });
  const lanes = def.lanes.some((l) => l.roleCode === lane) || lane === SYSTEM ? def.lanes : [...def.lanes, { roleCode: lane, label: ROLE_LABEL[lane] ?? lane }];
  return { def: { ...def, lanes, steps: [...steps, step] }, id };
}

/** Retire une étape ; ce qui en dépendait hérite de ses prérequis. */
function removeStep(def: Definition, id: string): Definition {
  const gone = def.steps.find((s) => s.id === id);
  if (!gone) return def;
  const steps = def.steps.filter((s) => s.id !== id).map((s) => {
    if (!s.after.some((p) => p.stepId === id)) return s;
    const inherited = gone.after.filter((p) => !s.after.some((q) => q.stepId === p.stepId));
    return { ...s, after: [...s.after.filter((p) => p.stepId !== id), ...inherited] };
  });
  return { ...def, steps };
}

type DragState = { mode: "move" | "link"; id: string; startX: number; startY: number; x: number; y: number; lx: number; ly: number; active: boolean };
type DropTarget = { kind: "step"; id: string } | { kind: "lane"; index: number } | null;

/** Cible sous le pointeur : une étape (data-ops-step) ou un couloir (data-ops-lane). */
function dropTargetAt(clientX: number, clientY: number, ignoreId: string): DropTarget {
  if (typeof document === "undefined") return null;
  const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
  const stepEl = el?.closest("[data-ops-step]") as HTMLElement | null;
  const stepId = stepEl?.dataset.opsStep;
  if (stepId && stepId !== ignoreId) return { kind: "step", id: stepId };
  const laneEl = el?.closest("[data-ops-lane]") as HTMLElement | null;
  if (laneEl?.dataset.opsLane != null) return { kind: "lane", index: Number(laneEl.dataset.opsLane) };
  return null;
}

function descendants(def: Definition, id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const s of def.steps) if (s.after.some((p) => p.stepId === cur) && !out.has(s.id)) { out.add(s.id); stack.push(s.id); }
  }
  return out;
}

const btn = (kind: "primary" | "plain" | "danger" = "plain"): CSSProperties => ({
  height: 36,
  padding: "0 14px",
  borderRadius: 4,
  fontSize: 13,
  fontWeight: kind === "primary" ? 600 : 500,
  cursor: "pointer",
  border: kind === "primary" ? 0 : `1px solid ${kind === "danger" ? "#E6B0AA" : "#CED4DA"}`,
  background: kind === "primary" ? RED : "#FFFFFF",
  color: kind === "primary" ? "#FFFFFF" : kind === "danger" ? "#A93226" : DARK,
});
const card: CSSProperties = { background: "#FFFFFF", border: `1px solid ${LINE}`, borderRadius: 6 };
const label: CSSProperties = { fontSize: 11, fontWeight: 600, color: MUTED, display: "block", marginBottom: 4 };
const input: CSSProperties = { width: "100%", boxSizing: "border-box", border: "1px solid #CED4DA", borderRadius: 4, padding: "8px 10px", fontSize: 13, color: DARK, fontFamily: "inherit", background: "#FFFFFF" };

export default function OpsProtocolsWorkspace({
  io,
  base,
  side,
  buildingName,
  initialProtocolId,
  onProtocolChange,
}: {
  io: OpsIO;
  base: string;
  side: Side;
  buildingName?: string;
  initialProtocolId?: string | null;
  onProtocolChange?: (id: string | null) => void;
}) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [protocolId, setProtocolId] = useState<string | null>(initialProtocolId ?? null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [draft, setDraft] = useState<Definition | null>(null);
  const [dirty, setDirty] = useState(false);
  const [showActive, setShowActive] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [note, setNote] = useState("");
  const [deciding, setDeciding] = useState<null | "reject" | "abandon">(null);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [target, setTarget] = useState<DropTarget>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const justDragged = useRef(false);

  const loadOverview = useCallback(async () => {
    try {
      const data = (await io.get(base)) as Overview;
      setOverview(data);
      return data;
    } catch (e) {
      setError((e as Error)?.message || "Chargement impossible.");
      return null;
    }
  }, [io, base]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const data = (await io.get(`${base}/${id}`)) as Detail;
      setDetail(data);
      setDraft(data.open ? (JSON.parse(JSON.stringify(data.open.definition)) as Definition) : null);
      setDirty(false);
      setShowActive(false);
      setSelected(null);
    } catch (e) {
      setError((e as Error)?.message || "Protocole introuvable.");
    }
  }, [io, base]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadOverview().then((data) => {
        const first = initialProtocolId || data?.protocols?.[0]?.id || null;
        if (first) {
          setProtocolId(first);
          void loadDetail(first);
        }
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [loadOverview, loadDetail, initialProtocolId]);

  const pick = (id: string) => {
    if (dirty && !window.confirm("Des modifications ne sont pas enregistrées. Les abandonner ?")) return;
    setProtocolId(id);
    onProtocolChange?.(id);
    setError("");
    setNotice("");
    void loadDetail(id);
  };

  const run = async <T,>(fn: () => Promise<T>, success?: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await fn();
      if (success) setNotice(success);
      return result;
    } catch (e) {
      setError((e as Error)?.message || "L’opération a échoué.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const refresh = async (id = protocolId) => {
    await loadOverview();
    if (id) await loadDetail(id);
  };

  const viewing: Definition | null = useMemo(() => {
    if (!detail) return null;
    if (draft && !showActive) return draft;
    return (detail.active?.definition ?? detail.open?.definition ?? null) as Definition | null;
  }, [detail, draft, showActive]);
  const editing = Boolean(draft && !showActive && detail?.open);
  const layout = useMemo(() => (viewing ? layoutSteps(viewing) : null), [viewing]);
  const step = viewing?.steps.find((s) => s.id === selected) ?? null;
  const planLocked = (s: Step | null) => Boolean(s && side === "client" && s.origin.type !== "EDITOR");

  const update = (next: Definition) => {
    setDraft(next);
    setDirty(true);
  };
  const patchStep = (id: string, patch: Partial<Step>) => {
    if (!draft) return;
    update({ ...draft, steps: draft.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  };

  // ── Glisser-déposer ──
  const stepName = (id: string) => draft?.steps.find((s) => s.id === id)?.title ?? id;
  const applyDrop = (d: DragState, drop: DropTarget) => {
    if (!draft || !drop || !layout) return;
    const moving = draft.steps.find((s) => s.id === d.id);
    if (!moving) return;
    setError("");
    if (d.mode === "link") {
      if (drop.kind !== "step") return;
      const to = draft.steps.find((s) => s.id === drop.id);
      if (!to) return;
      if (to.after.some((p) => p.stepId === moving.id)) { setNotice("Ce lien existe déjà."); return; }
      if (descendants(draft, to.id).has(moving.id)) { setError("Ce lien créerait une boucle : choisissez une étape qui vient après."); return; }
      patchStep(to.id, { after: [...to.after, { stepId: moving.id, ...(moving.kind === "CONDITION" ? { when: "YES" as const } : {}) }] });
      setSelected(to.id);
      setNotice(`« ${to.title} » attend maintenant aussi « ${moving.title} »${moving.kind === "CONDITION" ? " (réponse oui — modifiable à droite)" : ""}.`);
      return;
    }
    if (drop.kind === "step") {
      const anchor = draft.steps.find((s) => s.id === drop.id);
      if (!anchor) return;
      if (descendants(draft, moving.id).has(anchor.id)) { setError("Impossible : cette étape vient déjà après celle que vous déplacez."); return; }
      patchStep(moving.id, { after: [{ stepId: anchor.id, ...(anchor.kind === "CONDITION" ? { when: "YES" as const } : {}) }] });
      setSelected(moving.id);
      setNotice(`« ${moving.title} » se fait maintenant après « ${stepName(anchor.id)} ».`);
      return;
    }
    const lane = layout.lanes[drop.index];
    if (!lane || lane.roleCode === moving.lane) return;
    if (moving.kind !== "TASK" || lane.roleCode === SYSTEM) { setError("Les conditions et attentes restent dans leur couloir ; seule une étape change de rôle."); return; }
    if (planLocked(moving)) { setError("Une étape du plan garde son rôle : ajoutez plutôt une étape dans l’autre rôle."); return; }
    update({ ...draft, steps: draft.steps.map((s) => (s.id === moving.id ? { ...s, lane: lane.roleCode } : s)) });
    setSelected(moving.id);
    setNotice(`« ${moving.title} » est maintenant confiée à : ${lane.label}.`);
  };

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      setDrag((d) => {
        if (!d) return d;
        const active = d.active || Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6;
        const r = canvasRef.current?.getBoundingClientRect();
        return { ...d, x: e.clientX, y: e.clientY, lx: r ? e.clientX - r.left : e.clientX, ly: r ? e.clientY - r.top : e.clientY, active };
      });
      setTarget(dropTargetAt(e.clientX, e.clientY, drag.id));
    };
    const up = (e: PointerEvent) => {
      const d = drag;
      setDrag(null);
      setTarget(null);
      const moved = d.active || Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6;
      if (!moved) return;
      justDragged.current = true;
      setTimeout(() => { justDragged.current = false; }, 0);
      applyDrop(d, dropTargetAt(e.clientX, e.clientY, d.id));
    };
    const cancel = () => { setDrag(null); setTarget(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") cancel(); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- l'écoute suit le glisser en cours
  }, [drag?.id, drag?.mode]);

  const startDrag = (e: ReactPointerEvent, id: string, mode: DragState["mode"]) => {
    if (!editing || e.button !== 0) return;
    if (mode === "link") e.preventDefault();
    const r = canvasRef.current?.getBoundingClientRect();
    setDrag({ mode, id, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, lx: r ? e.clientX - r.left : 0, ly: r ? e.clientY - r.top : 0, active: mode === "link" });
  };

  const save = () => run(async () => {
    await io.put(`${base}/${protocolId}/versions/${detail!.open!.id}`, { definition: draft, lockVersion: detail!.open!.lockVersion });
    await refresh();
  }, "Brouillon enregistré.");

  const open = detail?.open;
  const editors = Array.isArray(open?.editors) ? open!.editors : [];
  const untouchedGenerated = open && editors.length === 0;

  // ── Rendu ──
  const width = layout ? LABEL_W + layout.columns * COL_W + 24 : 600;
  const height = layout ? Math.max(1, layout.lanes.length) * LANE_H : 200;

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start", color: DARK }}>
      <nav aria-label="Protocoles du bâtiment" style={{ ...card, flex: "1 1 230px", maxWidth: 270, padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", color: MUTED }}>PROTOCOLES{buildingName ? ` — ${buildingName.toUpperCase()}` : ""}</div>
        {!overview && <p style={{ fontSize: 13, color: MUTED }}>Chargement…</p>}
        {overview?.protocols?.length === 0 && (
          <p style={{ fontSize: 13, color: MUTED, margin: "4px 0" }}>Aucun protocole pour ce bâtiment.</p>
        )}
        {overview?.protocols?.map((p) => {
          const current = p.id === protocolId;
          const st = p.open ? STATUS[p.open.status] : p.active ? STATUS.APPROVED : STATUS.DRAFT;
          return (
            <button key={p.id} type="button" onClick={() => pick(p.id)} style={{ textAlign: "left", display: "flex", flexDirection: "column", gap: 3, padding: "8px 10px", borderRadius: 4, cursor: "pointer", fontFamily: "inherit", background: current ? "#FDEDEC" : "transparent", border: `1px solid ${current ? "#F5B7B1" : "transparent"}`, color: DARK }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>{p.name}</span>
              <span style={{ fontSize: 11, color: MUTED }}>
                {p.active ? `v${p.active.versionNumber} en service` : "Pas encore en service"}
                {p.open ? ` · v${p.open.versionNumber} ${st[0].toLowerCase()}` : ""}
                {p.planChanged ? " · plan modifié" : ""}
              </span>
            </button>
          );
        })}
        {side === "firm" && (overview?.generatable?.length ?? 0) > 0 && (
          <button type="button" disabled={busy} style={{ ...btn("primary"), marginTop: 6 }} onClick={() => run(async () => {
            const r = await io.post(`${base}/generate`, {});
            const data = await loadOverview();
            const first = r?.created?.[0]?.id || data?.protocols?.[0]?.id;
            if (first) pick(first);
            return r;
          }, "Protocoles générés à partir du plan approuvé. Ils sont en brouillon : rien ne s’exécute avant l’approbation.")}>
            Générer {overview!.generatable.length} protocole{overview!.generatable.length > 1 ? "s" : ""} à partir du plan
          </button>
        )}
        {overview && !overview.plan && (
          <p style={{ fontSize: 11, lineHeight: 1.5, color: MUTED, margin: "6px 0 0" }}>Aucun PMU ni PSI approuvé pour ce bâtiment : les protocoles d’incident se génèrent à partir du plan approuvé.</p>
        )}
        {!creating ? (
          <button type="button" style={{ ...btn(), marginTop: 6, borderStyle: "dashed" }} onClick={() => setCreating(true)}>+ Nouveau protocole</button>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await io.post(`${base}/custom`, { name: newName, triggerKind: "MANUAL" }); setCreating(false); setNewName(""); await loadOverview(); pick(r.id); return r; }); }} style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
            <label style={label} htmlFor="ops-new-name">Nom du protocole</label>
            <input id="ops-new-name" style={input} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ex. : Vérification des issues" />
            <div style={{ display: "flex", gap: 6 }}>
              <button type="submit" style={btn("primary")} disabled={busy || !newName.trim()}>Créer</button>
              <button type="button" style={btn()} onClick={() => setCreating(false)}>Annuler</button>
            </div>
          </form>
        )}
        <p style={{ fontSize: 11, lineHeight: 1.5, color: MUTED, margin: "8px 0 0" }}>
          Un protocole s’exécute seulement dans sa version approuvée. {side === "client" ? "Vous pouvez ajouter des étapes, des conditions et des attentes et régler délais et escalades ; les étapes tirées du plan se modifient avec votre firme." : "Les couloirs sont les rôles de l’organigramme du plan."}
        </p>
      </nav>

      <main style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        {overview?.engine && (
          <div style={{ ...card, padding: "10px 14px", display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", borderColor: overview.engine.enabled ? "#B7DFC0" : LINE }}>
            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, background: overview.engine.enabled ? "#27AE60" : "#ADB5BD" }} />
            <span style={{ flex: "1 1 320px", fontSize: 13 }}>
              <strong>{overview.engine.enabled ? "Les protocoles approuvés pilotent les incidents" : "Exécution des protocoles désactivée"}</strong>
              <span style={{ color: MUTED }}> — {overview.engine.clientName}. {overview.engine.enabled ? "Un type d’incident sans protocole approuvé garde le déroulement habituel." : "Les incidents suivent le déroulement habituel (liste du coordonnateur et avis « Rapport au poste »)."}</span>
            </span>
            {side === "firm" && (
              <button type="button" style={btn(overview.engine.enabled ? "plain" : "primary")} disabled={busy} onClick={() => {
                const enabled = !overview.engine!.enabled;
                if (enabled && !window.confirm(`Activer l’exécution des protocoles approuvés pour tous les bâtiments de ${overview.engine!.clientName} ? Faites d’abord un exercice pour vérifier.`)) return;
                void run(async () => { await io.put(`${base}/engine`, { enabled }); await refresh(); }, enabled ? "Exécution activée : les prochains incidents suivront les protocoles approuvés." : "Exécution désactivée : retour au déroulement habituel.");
              }}>
                {overview.engine.enabled ? "Désactiver" : "Activer pour ce client"}
              </button>
            )}
          </div>
        )}
        {(() => {
          // Le plan approuvé a changé depuis la mise en service : les protocoles restent en service tels quels, à revoir.
          const stale = (overview?.protocols ?? []).filter((p) => p.planChanged && p.active);
          const noEnglish = (overview?.protocols ?? []).filter((p) => !p.planChanged && p.missingEnglish && p.active);
          if (stale.length === 0 && noEnglish.length === 0) return null;
          if (stale.length === 0) return (
            <div role="status" style={{ ...card, padding: "10px 14px", fontSize: 13, borderColor: "#F9E79F", background: "#FEF9E7", color: "#7D6608" }}>
              <strong>Version anglaise manquante — {noEnglish.length} protocole{noEnglish.length > 1 ? "s" : ""}</strong>
              {" : "}{noEnglish.map((p) => p.name).join(", ")}.{" "}
              {side === "firm"
                ? "Tirés du plan avant l’ajout de l’anglais : « Régénérer depuis le plan » reprend l’anglais du plan, puis approuvez. D’ici là, les membres reçoivent le français."
                : "La firme-conseil doit les régénérer pour ajouter l’anglais du plan. D’ici là, les membres reçoivent le français."}
            </div>
          );
          return (
            <div role="status" style={{ ...card, padding: "10px 14px", fontSize: 13, borderColor: "#F9E79F", background: "#FEF9E7", color: "#7D6608" }}>
              <strong>Plan modifié depuis la mise en service — {stale.length} protocole{stale.length > 1 ? "s" : ""} à revoir</strong>
              {" : "}{stale.map((p) => p.name).join(", ")}.{" "}
              {side === "firm"
                ? "Ouvrez chacun et choisissez « Régénérer depuis le plan », vérifiez puis approuvez. D’ici là, la version en service continue de s’appliquer."
                : "La firme-conseil doit les régénérer à partir du nouveau plan. D’ici là, la version en service continue de s’appliquer."}
            </div>
          );
        })()}
        {(error || notice) && (
          <div role={error ? "alert" : "status"} style={{ ...card, padding: "10px 14px", fontSize: 13, borderColor: error ? "#E6B0AA" : "#B7DFC0", background: error ? "#FDEDEC" : "#EEF8F0", color: error ? "#922B21" : "#1E6B34" }}>{error || notice}</div>
        )}
        {!detail && (overview?.protocols?.length ?? 0) > 0 && <p style={{ fontSize: 13, color: MUTED }}>Chargement du protocole…</p>}
        {detail && (
          <>
            <header style={{ ...card, padding: "12px 16px", display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
              <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                <div style={{ fontSize: 12, color: MUTED }}>Déclencheur : {detail.triggerLabel || TRIGGERS[detail.triggerKind] || detail.triggerKind}</div>
                <h2 style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 700 }}>{detail.name}</h2>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                {open && <Chip status={open.status} text={`v${open.versionNumber} · ${STATUS[open.status]?.[0]}`} />}
                {detail.active && <Chip status="APPROVED" text={`v${detail.active.versionNumber} · en service`} />}
                {open && detail.active && (
                  <button type="button" style={btn()} onClick={() => { setShowActive(!showActive); setSelected(null); }}>
                    {showActive ? "Voir le brouillon" : "Voir la version en service"}
                  </button>
                )}
                {!open && (
                  <button type="button" style={btn("primary")} disabled={busy} onClick={() => run(async () => { await io.post(`${base}/${protocolId}/drafts`); await refresh(); })}>Modifier</button>
                )}
                {!open && side === "firm" && (() => { const row = overview?.protocols?.find((p) => p.id === protocolId); return Boolean(row?.planChanged || row?.missingEnglish); })() && (
                  <button type="button" style={btn()} disabled={busy} onClick={() => run(async () => { const r = await io.post(`${base}/${protocolId}/regenerate`); await refresh(); return r; }, "Nouvelle version régénérée à partir du plan, à vérifier puis approuver.")}>Régénérer depuis le plan</button>
                )}
                {editing && dirty && <button type="button" style={btn("primary")} disabled={busy} onClick={save}>Enregistrer</button>}
                {editing && open && !dirty && open.status === "DRAFT" && editors.length > 0 && (
                  <button type="button" style={btn("primary")} disabled={busy} onClick={() => run(async () => { await io.post(`${base}/${protocolId}/versions/${open.id}/submit`); await refresh(); }, "Soumis pour approbation. Une autre personne doit l’approuver.")}>Soumettre pour approbation</button>
                )}
                {editing && open && !dirty && (open.status === "SUBMITTED" || untouchedGenerated) && (
                  <button type="button" style={btn("primary")} disabled={busy} onClick={() => run(async () => { await io.post(`${base}/${protocolId}/versions/${open.id}/approve`, {}); await refresh(); }, "Approuvé : cette version est maintenant en service.")}>
                    {untouchedGenerated && open.status === "DRAFT" ? "Approuver (tel que tiré du plan)" : "Approuver"}
                  </button>
                )}
                {editing && open && !dirty && (
                  <button type="button" style={btn("danger")} disabled={busy} onClick={() => { setDeciding(open.status === "SUBMITTED" ? "reject" : "abandon"); setNote(""); }}>
                    {open.status === "SUBMITTED" ? "Refuser" : "Abandonner le brouillon"}
                  </button>
                )}
              </div>
              {deciding && open && (
                <form style={{ flexBasis: "100%", display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); void run(async () => { await io.post(`${base}/${protocolId}/versions/${open.id}/reject`, { note }); setDeciding(null); await refresh(); }, deciding === "reject" ? "Version refusée." : "Brouillon abandonné."); }}>
                  <div style={{ flex: "1 1 300px" }}>
                    <label style={label} htmlFor="ops-note">{deciding === "reject" ? "Ce qui doit être corrigé" : "Raison de l’abandon"}</label>
                    <input id="ops-note" style={input} value={note} onChange={(e) => setNote(e.target.value)} />
                  </div>
                  <button type="submit" style={btn("danger")} disabled={busy || !note.trim()}>Confirmer</button>
                  <button type="button" style={btn()} onClick={() => setDeciding(null)}>Annuler</button>
                </form>
              )}
            </header>

            {editing && (
              <p style={{ margin: 0, fontSize: 12, color: MUTED }}>
                Cliquez sur une étape pour la modifier, puis « Insérer après » pour ajouter une étape, une condition ou une attente. Glissez une étape sur une autre pour la placer après elle, ou sur un autre couloir pour changer de rôle ; tirez la poignée ● d’une étape vers une autre pour les relier (Échap annule). La version en service reste active jusqu’à l’approbation.
              </p>
            )}

            {viewing && layout && (
              <div style={{ ...card, overflowX: "auto" }}>
                {layout.cycle && <p role="alert" style={{ margin: 12, fontSize: 13, color: "#922B21" }}>Les liens forment une boucle : retirez un prérequis pour corriger.</p>}
                <div ref={canvasRef} style={{ position: "relative", width, height, userSelect: drag?.active ? "none" : undefined }}>
                  {layout.lanes.map((l, i) => (
                    <div key={l.roleCode} data-ops-lane={i} style={{ position: "absolute", left: 0, top: i * LANE_H, width, height: LANE_H, background: drag?.mode === "move" && drag.active && target?.kind === "lane" && target.index === i ? "#FDEDEC" : i % 2 ? "#FFFFFF" : "#FAFBFC", borderBottom: "1px solid #F1F3F5" }}>
                      <div style={{ width: LABEL_W - 16, padding: "0 12px", height: LANE_H, display: "flex", alignItems: "center", fontSize: 12, fontWeight: 600, lineHeight: 1.3, borderRight: "1px solid #E9ECEF" }}>{l.label}</div>
                    </div>
                  ))}
                  <svg aria-hidden="true" width={width} height={height} style={{ position: "absolute", left: 0, top: 0 }} fill="none">
                    {viewing.steps.flatMap((s) => s.after.map((p) => {
                      const a = layout.pos[p.stepId];
                      const b = layout.pos[s.id];
                      if (!a || !b) return null;
                      const x1 = LABEL_W + a.column * COL_W + NODE_W;
                      const y1 = a.lane * LANE_H + LANE_H / 2;
                      const x2 = LABEL_W + b.column * COL_W;
                      const y2 = b.lane * LANE_H + LANE_H / 2;
                      // Le trait longe le couloir de départ puis descend juste avant l'étape visée (il ne passe pas sous une autre étape).
                      const mx = x2 > x1 ? x2 - Math.min(14, (x2 - x1) / 2) : x1 + 8;
                      return (
                        <g key={`${p.stepId}-${s.id}`}>
                          <path d={`M${x1} ${y1} H${mx} V${y2} H${x2 - 2}`} stroke={p.when === "NO" ? "#ADB5BD" : "#8E9AA6"} strokeWidth={1.5} strokeDasharray={p.when === "NO" ? "4 4" : undefined} />
                          {p.when && <text x={x2 - 30} y={y2 - 6} fontSize={10} fontWeight={600} fill={p.when === "YES" ? "#1E6B34" : MUTED}>{p.when === "YES" ? "Oui" : "Non"}</text>}
                        </g>
                      );
                    }))}
                    {drag?.mode === "link" && layout.pos[drag.id] && (() => {
                      const a = layout.pos[drag.id];
                      const p = { x: drag.lx, y: drag.ly };
                      return <path d={`M${LABEL_W + a.column * COL_W + NODE_W} ${a.lane * LANE_H + LANE_H / 2} L${p.x} ${p.y}`} stroke={RED} strokeWidth={2} strokeDasharray="5 4" />;
                    })()}
                  </svg>
                  {viewing.steps.map((s) => {
                    const p = layout.pos[s.id];
                    if (!p) return null;
                    const on = s.id === selected;
                    const isTarget = drag?.active && target?.kind === "step" && target.id === s.id;
                    const isDragged = drag?.active && drag.mode === "move" && drag.id === s.id;
                    const tone = s.kind === "CONDITION" ? ["#FFF8E1", "#E0A800", "#6B4B00"] : s.kind === "WAIT" ? ["#EEF2F6", "#8795A1", "#4A5560"] : ["#FFFFFF", "#CED4DA", MUTED];
                    const kindLabel = s.kind === "CONDITION" ? "CONDITION" : s.kind === "WAIT" ? "ATTENTE" : s.ackSeconds ? `ACCUSÉ ${minutes(s.ackSeconds).toUpperCase()}` : "ÉTAPE";
                    return (
                      <div key={s.id} style={{ position: "absolute", left: LABEL_W + p.column * COL_W, top: p.lane * LANE_H + (LANE_H - NODE_H) / 2, width: NODE_W, height: NODE_H }}>
                        <button type="button" aria-pressed={on} data-ops-step={s.id} onClick={() => { if (!justDragged.current) setSelected(s.id); }} title={s.text || s.title}
                          onPointerDown={(e) => startDrag(e, s.id, "move")}
                          style={{ width: NODE_W, height: NODE_H, boxSizing: "border-box", padding: "6px 8px", display: "flex", flexDirection: "column", gap: 3, textAlign: "left", borderRadius: 6, cursor: editing ? (isDragged ? "grabbing" : "grab") : "pointer", overflow: "hidden", fontFamily: "inherit", background: isTarget ? "#FDEDEC" : tone[0], color: DARK, opacity: isDragged ? 0.45 : 1, touchAction: editing ? "none" : undefined, border: on || isTarget ? `2px solid ${RED}` : `1px solid ${tone[1]}`, boxShadow: on ? "0 0 0 3px #FADBD8" : "none" }}>
                          <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.05em", color: tone[2] }}>{kindLabel}{s.origin.type === "EDITOR" ? " · AJOUT" : ""}</span>
                          <span style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.25, display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{s.title}</span>
                        </button>
                        {editing && (
                          <span aria-hidden="true" title="Tirer vers une autre étape pour les relier" onPointerDown={(e) => startDrag(e, s.id, "link")}
                            style={{ position: "absolute", right: -9, top: NODE_H / 2 - 9, width: 18, height: 18, borderRadius: 9, background: "#FFFFFF", border: `2px solid ${RED}`, cursor: "crosshair", touchAction: "none", boxSizing: "border-box" }} />
                        )}
                      </div>
                    );
                  })}
                  {drag?.active && drag.mode === "move" && (() => {
                    const moving = viewing.steps.find((x) => x.id === drag.id);
                    const p = { x: drag.lx, y: drag.ly };
                    return moving ? (
                      <div aria-hidden="true" style={{ position: "absolute", left: p.x - NODE_W / 2, top: p.y - 20, width: NODE_W, padding: "6px 8px", borderRadius: 6, background: "#FFFFFF", border: `2px dashed ${RED}`, fontSize: 12, fontWeight: 600, pointerEvents: "none", boxShadow: "0 4px 12px rgba(44,62,80,0.18)" }}>{moving.title}</div>
                    ) : null;
                  })()}
                </div>
              </div>
            )}

            {detail.triggerKind !== "INCIDENT_TYPE" && (
              <RoutinePanel io={io} base={base} detail={detail} busy={busy} run={run} onChanged={() => void refresh()} />
            )}

            <section style={{ ...card, padding: 14 }}>
              <h3 style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 700 }}>Versions et journal</h3>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
                <ul style={{ flex: "1 1 220px", margin: 0, padding: 0, listStyle: "none", fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }}>
                  {detail.history.map((v) => (
                    <li key={v.id}><Chip status={v.status} text={`v${v.versionNumber} · ${STATUS[v.status]?.[0]}`} /> <span style={{ color: MUTED }}>{new Date(v.decidedAt || v.createdAt).toLocaleDateString("fr-CA")}{v.decisionNote ? ` — ${v.decisionNote}` : ""}</span></li>
                  ))}
                </ul>
                <ul style={{ flex: "2 1 320px", margin: 0, padding: 0, listStyle: "none", fontSize: 12, display: "flex", flexDirection: "column", gap: 4, maxHeight: 180, overflowY: "auto" }}>
                  {detail.audit.map((a) => (
                    <li key={a.id}><strong>{AUDIT[a.action] ?? a.action}</strong> <span style={{ color: MUTED }}>— {a.actorType === "SYSTEM" ? "CORO" : a.actorLabel} · {new Date(a.createdAt).toLocaleString("fr-CA", { dateStyle: "short", timeStyle: "short" })}</span></li>
                  ))}
                </ul>
              </div>
            </section>
          </>
        )}
      </main>

      {detail && (
        <aside aria-label="Propriétés de l’étape" style={{ ...card, flex: "1 1 300px", maxWidth: 360, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          {!step && <p style={{ margin: 0, fontSize: 13, color: MUTED }}>Sélectionnez une étape du schéma pour voir {editing ? "et modifier " : ""}ses réglages.</p>}
          {step && (
            <StepPanel
              step={step}
              def={viewing!}
              editing={editing}
              locked={planLocked(step)}
              onPatch={(patch) => patchStep(step.id, patch)}
              onLane={(lane) => {
                if (!draft) return;
                const lanes = draft.lanes.some((l) => l.roleCode === lane) || lane === SYSTEM ? draft.lanes : [...draft.lanes, { roleCode: lane, label: ROLE_LABEL[lane] ?? lane }];
                update({ ...draft, lanes, steps: draft.steps.map((s) => (s.id === step.id ? { ...s, lane } : s)) });
              }}
              onInsert={(kind) => { if (!draft) return; const r = insertAfter(draft, step.id, kind); update(r.def); setSelected(r.id); }}
              onRemove={() => { if (!draft) return; update(removeStep(draft, step.id)); setSelected(null); }}
              onPrereqs={(after) => patchStep(step.id, { after })}
              onTranslate={async () => {
                setError("");
                try {
                  const r = (await io.post(`${base}/${protocolId}/translate`, { texts: [step.title, step.text || step.title] })) as { translations: string[] };
                  patchStep(step.id, { titleEN: r.translations[0] || undefined, textEN: r.translations[1] || undefined });
                } catch (e) {
                  setError((e as Error)?.message || "Traduction impossible pour le moment.");
                }
              }}
            />
          )}
        </aside>
      )}
    </div>
  );
}

function Chip({ status, text }: { status: string; text: string }) {
  const tone = STATUS[status] ?? STATUS.DRAFT;
  return <span style={{ fontSize: 12, padding: "3px 9px", borderRadius: 4, background: tone[1], color: tone[2], fontWeight: 600, whiteSpace: "nowrap" }}>{text}</span>;
}

function StepPanel({ step, def, editing, locked, onPatch, onLane, onInsert, onRemove, onPrereqs, onTranslate }: {
  step: Step;
  def: Definition;
  editing: boolean;
  locked: boolean;
  onPatch: (patch: Partial<Step>) => void;
  onLane: (lane: string) => void;
  onInsert: (kind: Step["kind"]) => void;
  onRemove: () => void;
  onPrereqs: (after: Prereq[]) => void;
  onTranslate: () => Promise<void>;
}) {
  const [translating, setTranslating] = useState(false);
  const kind = step.kind === "CONDITION" ? "Condition" : step.kind === "WAIT" ? "Attente" : "Étape";
  const others = def.steps.filter((s) => s.id !== step.id && !descendants(def, step.id).has(s.id) && !step.after.some((p) => p.stepId === s.id));
  const titleOf = (id: string) => def.steps.find((s) => s.id === id)?.title ?? id;
  const laneOptions = step.kind === "TASK" ? [...def.lanes.filter((l) => l.roleCode !== SYSTEM).map((l) => [l.roleCode, l.label] as [string, string]), ...ROLES.filter(([c]) => !def.lanes.some((l) => l.roleCode === c))] : [[SYSTEM, "Conditions et attentes"] as [string, string], ...def.lanes.map((l) => [l.roleCode, l.label] as [string, string])];
  const source = step.origin.type === "EDITOR" ? "Ajoutée dans l’éditeur" : `${step.origin.type === "PLAN" ? "Plan approuvé" : "Bibliothèque CORO"} — procédure ${step.origin.procedureCode ?? ""}${step.origin.roleCode ? `, ${ROLE_LABEL[step.origin.roleCode] ?? step.origin.roleCode}` : ""}`;
  const disabled = !editing;

  return (
    <>
      <div>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", color: MUTED }}>{kind.toUpperCase()}</span>
        {editing && !locked ? (
          <input aria-label="Titre" style={{ ...input, marginTop: 4, fontWeight: 600 }} value={step.title} maxLength={160} onChange={(e) => onPatch({ title: e.target.value })} />
        ) : (
          <h3 style={{ margin: "4px 0 0", fontSize: 15, fontWeight: 700, lineHeight: 1.35 }}>{step.title}</h3>
        )}
      </div>

      {step.kind === "TASK" && (
        <div>
          <span style={label}>Consigne</span>
          {editing && !locked ? (
            <textarea aria-label="Consigne" style={{ ...input, minHeight: 90, resize: "vertical" }} value={step.text ?? ""} maxLength={2000} onChange={(e) => onPatch({ text: e.target.value })} />
          ) : (
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, background: "#F8F9FA", border: "1px solid #E9ECEF", borderRadius: 4, padding: "8px 10px" }}>{step.text || step.title}</p>
          )}
        </div>
      )}

      {step.kind === "TASK" && (
        <div lang="en" style={{ borderTop: `1px solid ${LINE}`, paddingTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={label}>English (avis aux membres)</span>
            {editing && !locked && (
              <button type="button" style={{ ...btn(), height: 28, padding: "0 10px", fontSize: 12 }} disabled={translating} onClick={() => { setTranslating(true); void onTranslate().finally(() => setTranslating(false)); }}>
                {translating ? "Traduction…" : step.titleEN ? "Retraduire" : "Proposer l’anglais"}
              </button>
            )}
          </div>
          {editing && !locked ? (
            <>
              <input aria-label="Title (English)" style={input} value={step.titleEN ?? ""} maxLength={160} placeholder="Title" onChange={(e) => onPatch({ titleEN: e.target.value || undefined })} />
              <textarea aria-label="Instruction (English)" style={{ ...input, minHeight: 70, resize: "vertical" }} value={step.textEN ?? ""} maxLength={2000} placeholder="Instruction" onChange={(e) => onPatch({ textEN: e.target.value || undefined })} />
            </>
          ) : step.titleEN ? (
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, background: "#F8F9FA", border: "1px solid #E9ECEF", borderRadius: 4, padding: "8px 10px" }}><strong>{step.titleEN}</strong>{step.textEN && step.textEN !== step.titleEN ? <><br />{step.textEN}</> : null}</p>
          ) : (
            <p style={{ margin: 0, fontSize: 12, color: "#A93226" }}>Pas encore d’anglais : le français sera envoyé aussi en version anglaise.{editing && !locked ? " Utilisez « Proposer l’anglais »." : ""}</p>
          )}
        </div>
      )}

      <div>
        <label style={label} htmlFor="ops-lane">{step.kind === "TASK" ? "Rôle (couloir)" : "Couloir"}</label>
        <select id="ops-lane" style={input} value={step.lane} disabled={disabled || locked} onChange={(e) => onLane(e.target.value)}>
          {laneOptions.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </div>

      {step.kind === "TASK" && (
        <>
          <div>
            <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>
              <input type="checkbox" disabled={disabled} checked={Boolean(step.ackSeconds)} onChange={(e) => onPatch({ ackSeconds: e.target.checked ? 120 : null })} />
              Accusé de réception exigé
            </label>
            {Boolean(step.ackSeconds) && (
              <select aria-label="Délai d’accusé" style={{ ...input, marginTop: 6 }} disabled={disabled} value={step.ackSeconds ?? 120} onChange={(e) => onPatch({ ackSeconds: Number(e.target.value) })}>
                {ACK_CHOICES.map((s) => <option key={s} value={s}>Dans les {minutes(s)}</option>)}
              </select>
            )}
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend style={label}>Escalade si pas d’accusé, dans l’ordre</legend>
            {ESCALATIONS.map(([code, name]) => (
              <label key={code} style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
                <input type="checkbox" disabled={disabled} checked={(step.escalation ?? []).includes(code)} onChange={(e) => {
                  const set = new Set(step.escalation ?? []);
                  if (e.target.checked) set.add(code); else set.delete(code);
                  onPatch({ escalation: ESCALATIONS.map(([c]) => c).filter((c) => set.has(c)) });
                }} />
                {name}
              </label>
            ))}
          </fieldset>
          <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>
            <input type="checkbox" disabled={disabled} checked={Boolean(step.originFloorFirst)} onChange={(e) => onPatch({ originFloorFirst: e.target.checked || undefined })} />
            Commencer par l’étage d’origine du signal
          </label>
        </>
      )}

      {step.kind === "CONDITION" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div>
            <label style={label} htmlFor="ops-predicate">Question posée au déclenchement</label>
            <select id="ops-predicate" style={input} disabled={disabled} value={step.condition?.predicate ?? "IS_EXERCISE"} onChange={(e) => {
              const name = PREDICATES.find(([c]) => c === e.target.value)?.[1] ?? "Condition";
              onPatch({ condition: { predicate: e.target.value, ...(e.target.value === "ROLE_PRESENT" ? { roleCode: "ROLE-ACC" } : {}), ...(e.target.value === "OCCUPANTS_AT_LEAST" ? { minimum: 1 } : {}) }, title: name });
            }}>
              {PREDICATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </div>
          {step.condition?.predicate === "ROLE_PRESENT" && (
            <select aria-label="Rôle vérifié" style={input} disabled={disabled} value={step.condition.roleCode ?? "ROLE-ACC"} onChange={(e) => onPatch({ condition: { ...step.condition!, roleCode: e.target.value }, title: `${ROLE_LABEL[e.target.value] ?? e.target.value} présent ?` })}>
              {ROLES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          )}
          {step.condition?.predicate === "OCCUPANTS_AT_LEAST" && (
            <input aria-label="Nombre minimal de personnes" type="number" min={1} style={input} disabled={disabled} value={step.condition.minimum ?? 1} onChange={(e) => onPatch({ condition: { ...step.condition!, minimum: Number(e.target.value) || 1 }, title: `Au moins ${Number(e.target.value) || 1} personnes présentes ?` })} />
          )}
          <p style={{ margin: 0, fontSize: 11, color: MUTED, lineHeight: 1.5 }}>Lue dans Sentinelle et l’incident au moment où la condition est atteinte. Les étapes qui suivent indiquent leur branche (oui ou non) dans leurs prérequis.</p>
        </div>
      )}

      {step.kind === "WAIT" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div>
            <label style={label} htmlFor="ops-wait">Fin de l’attente</label>
            <select id="ops-wait" style={input} disabled={disabled} value={step.wait?.mode ?? "MANUAL"} onChange={(e) => onPatch({ wait: e.target.value === "DURATION" ? { mode: "DURATION", seconds: 300 } : { mode: "MANUAL", reminderSeconds: 900 } })}>
              <option value="MANUAL">Confirmée par une personne (ex. autorisation des pompiers)</option>
              <option value="DURATION">Après un délai</option>
            </select>
          </div>
          {step.wait?.mode === "DURATION" ? (
            <select aria-label="Durée" style={input} disabled={disabled} value={step.wait.seconds ?? 300} onChange={(e) => onPatch({ wait: { mode: "DURATION", seconds: Number(e.target.value) } })}>
              {[30, 60, 120, 300, 600, 900, 1800, 3600].map((s) => <option key={s} value={s}>{minutes(s)}</option>)}
            </select>
          ) : (
            <select aria-label="Rappel" style={input} disabled={disabled} value={step.wait?.reminderSeconds ?? 0} onChange={(e) => onPatch({ wait: { mode: "MANUAL", ...(Number(e.target.value) ? { reminderSeconds: Number(e.target.value) } : {}) } })}>
              <option value={0}>Sans rappel</option>
              {[300, 600, 900, 1800].map((s) => <option key={s} value={s}>Rappel toutes les {minutes(s)}</option>)}
            </select>
          )}
        </div>
      )}

      <div>
        <span style={label}>Démarre après</span>
        {step.after.length === 0 && <p style={{ margin: 0, fontSize: 13 }}>Le déclenchement du protocole</p>}
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
          {step.after.map((p) => {
            const parent = def.steps.find((s) => s.id === p.stepId);
            return (
              <li key={p.stepId} style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ flex: "1 1 140px" }}>{titleOf(p.stepId)}</span>
                {parent?.kind === "CONDITION" && (
                  <select aria-label="Branche" disabled={disabled} style={{ ...input, width: 90 }} value={p.when ?? "YES"} onChange={(e) => onPrereqs(step.after.map((q) => (q.stepId === p.stepId ? { stepId: q.stepId, when: e.target.value as "YES" | "NO" } : q)))}>
                    <option value="YES">si oui</option>
                    <option value="NO">si non</option>
                  </select>
                )}
                {editing && <button type="button" aria-label={`Retirer le prérequis ${titleOf(p.stepId)}`} style={{ ...btn(), height: 28, padding: "0 8px" }} onClick={() => onPrereqs(step.after.filter((q) => q.stepId !== p.stepId))}>×</button>}
              </li>
            );
          })}
        </ul>
        {editing && others.length > 0 && (
          <select aria-label="Ajouter un prérequis" style={{ ...input, marginTop: 6 }} value="" onChange={(e) => {
            const parent = def.steps.find((s) => s.id === e.target.value);
            if (parent) onPrereqs([...step.after, { stepId: parent.id, ...(parent.kind === "CONDITION" ? { when: "YES" as const } : {}) }]);
          }}>
            <option value="">+ Attendre aussi une autre étape…</option>
            {others.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        )}
      </div>

      {editing && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, borderTop: "1px solid #E9ECEF", paddingTop: 10 }}>
          <span style={{ ...label, flexBasis: "100%" }}>Insérer après cette étape</span>
          <button type="button" style={btn()} onClick={() => onInsert("TASK")}>+ Étape</button>
          <button type="button" style={{ ...btn(), borderColor: "#E0A800", background: "#FFF8E1", color: "#6B4B00" }} onClick={() => onInsert("CONDITION")}>+ Condition</button>
          <button type="button" style={{ ...btn(), borderColor: "#8795A1", background: "#EEF2F6" }} onClick={() => onInsert("WAIT")}>+ Attente</button>
          {!locked && <button type="button" style={{ ...btn("danger"), marginLeft: "auto" }} onClick={onRemove}>Retirer</button>}
        </div>
      )}

      <div style={{ fontSize: 11, lineHeight: 1.5, color: MUTED, borderTop: "1px solid #E9ECEF", paddingTop: 10 }}>
        Source : {source}
        {locked && editing && <><br />Étape du plan : son texte et son rôle se modifient avec votre firme ; vous pouvez régler l’accusé et l’escalade.</>}
      </div>
    </>
  );
}

type RoutineRun = {
  id: string;
  status: string;
  trigger: string;
  launchedByLabel: string | null;
  createdAt: string;
  completedAt: string | null;
  steps: Array<{ id: string; kind: string; title: string; text: string | null; status: string; outcome: string | null; doneByLabel: string | null; finishedAt: string | null }>;
};
const DAY_NAMES = ["Dim.", "Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam."];
const RUN_TRIGGER: Record<string, string> = { SCHEDULE: "Programmée", EVENT: "Sur événement", MANUAL: "Lancée à la main" };

/** Routine : réglage du déclencheur, lancement et suivi des exécutions. */
function RoutinePanel({ io, base, detail, busy, run, onChanged }: {
  io: OpsIO;
  base: string;
  detail: Detail;
  busy: boolean;
  run: <T>(fn: () => Promise<T>, success?: string) => Promise<T | null>;
  onChanged: () => void;
}) {
  const routinesBase = base.replace(/\/protocols$/, "/routines");
  const cfg = detail.triggerConfig ?? {};
  const [kind, setKind] = useState(detail.triggerKind === "INCIDENT_TYPE" ? "MANUAL" : detail.triggerKind);
  const [frequency, setFrequency] = useState(cfg.frequency ?? "WEEKLY");
  const [weekdays, setWeekdays] = useState<number[]>(cfg.weekdays ?? [1]);
  const [dayOfMonth, setDayOfMonth] = useState(cfg.dayOfMonth ?? 1);
  const [time, setTime] = useState(cfg.time ?? "08:00");
  const [eventType, setEventType] = useState(cfg.eventType ?? detail.eventTypes?.[0]?.type ?? "panel.test");
  const [floor, setFloor] = useState(cfg.floor ?? "");
  const [runs, setRuns] = useState<RoutineRun[]>([]);

  const load = useCallback(async () => {
    try {
      setRuns((await io.get(`${routinesBase}?protocolId=${detail.id}`)) as RoutineRun[]);
    } catch {
      setRuns([]);
    }
  }, [io, routinesBase, detail.id]);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const saveTrigger = () => run(async () => {
    const triggerConfig = kind === "SCHEDULE" ? { frequency, weekdays, dayOfMonth, time } : kind === "EVENT" ? { eventType, floor } : null;
    await io.put(`${base}/${detail.id}/trigger`, { triggerKind: kind, triggerConfig });
    onChanged();
  }, "Déclencheur enregistré.");

  return (
    <section style={{ ...card, padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
      <h3 style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>Routine : déclencheur et exécutions</h3>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
        <div style={{ flex: "1 1 180px" }}>
          <label style={label} htmlFor="ops-trigger-kind">Lancement</label>
          <select id="ops-trigger-kind" style={input} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="MANUAL">À la demande</option>
            <option value="SCHEDULE">Selon un horaire</option>
            <option value="EVENT">À un événement du bâtiment</option>
          </select>
        </div>
        {kind === "SCHEDULE" && (
          <>
            <div style={{ flex: "1 1 150px" }}>
              <label style={label} htmlFor="ops-frequency">Fréquence</label>
              <select id="ops-frequency" style={input} value={frequency} onChange={(e) => setFrequency(e.target.value)}>
                <option value="DAILY">Chaque jour</option>
                <option value="WEEKLY">Certains jours</option>
                <option value="MONTHLY">Chaque mois</option>
              </select>
            </div>
            {frequency === "WEEKLY" && (
              <fieldset style={{ border: 0, padding: 0, margin: 0, flex: "2 1 260px" }}>
                <legend style={label}>Jours</legend>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {DAY_NAMES.map((name, day) => (
                    <label key={name} style={{ fontSize: 12, display: "flex", gap: 4, alignItems: "center" }}>
                      <input type="checkbox" checked={weekdays.includes(day)} onChange={(e) => setWeekdays(e.target.checked ? [...weekdays, day].sort() : weekdays.filter((d) => d !== day))} />
                      {name}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {frequency === "MONTHLY" && (
              <div style={{ flex: "0 1 110px" }}>
                <label style={label} htmlFor="ops-dom">Jour du mois</label>
                <input id="ops-dom" type="number" min={1} max={28} style={input} value={dayOfMonth} onChange={(e) => setDayOfMonth(Number(e.target.value) || 1)} />
              </div>
            )}
            <div style={{ flex: "0 1 120px" }}>
              <label style={label} htmlFor="ops-time">Heure</label>
              <input id="ops-time" type="time" style={input} value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
          </>
        )}
        {kind === "EVENT" && (
          <>
            <div style={{ flex: "2 1 240px" }}>
              <label style={label} htmlFor="ops-event">Événement</label>
              <select id="ops-event" style={input} value={eventType} onChange={(e) => setEventType(e.target.value)}>
                {(detail.eventTypes ?? []).map((e) => <option key={e.type} value={e.type}>{e.label}</option>)}
              </select>
            </div>
            <div style={{ flex: "0 1 120px" }}>
              <label style={label} htmlFor="ops-floor">Étage (facultatif)</label>
              <input id="ops-floor" style={input} value={floor} onChange={(e) => setFloor(e.target.value)} />
            </div>
          </>
        )}
        <button type="button" style={btn()} disabled={busy} onClick={saveTrigger}>Enregistrer le déclencheur</button>
        <button type="button" style={btn("primary")} disabled={busy || !detail.active} title={detail.active ? undefined : "La routine doit être approuvée avant d’être lancée."} onClick={() => run(async () => { await io.post(`${base}/${detail.id}/launch`); await load(); }, "Routine lancée.")}>
          Lancer maintenant
        </button>
      </div>
      {!detail.active && <p style={{ margin: 0, fontSize: 12, color: MUTED }}>Une routine se lance seulement dans sa version approuvée.</p>}
      {runs.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: MUTED }}>Aucune exécution pour l’instant.</p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 10 }}>
          {runs.slice(0, 5).map((r) => (
            <li key={r.id} style={{ border: "1px solid #E9ECEF", borderRadius: 6, padding: 10 }}>
              <div style={{ fontSize: 12, color: MUTED, marginBottom: 6 }}>
                <strong style={{ color: DARK }}>{RUN_TRIGGER[r.trigger] ?? r.trigger}</strong> · {new Date(r.createdAt).toLocaleString("fr-CA", { dateStyle: "short", timeStyle: "short" })}
                {r.launchedByLabel ? ` · ${r.launchedByLabel}` : ""} · {r.status === "COMPLETED" ? "terminée" : r.status === "CANCELLED" ? "annulée" : "en cours"}
              </div>
              <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
                {r.steps.map((st) => (
                  <li key={st.id} style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span aria-hidden="true" style={{ width: 16, color: st.status === "DONE" ? "#1E6B34" : st.status === "ACTIVE" ? RED : "#ADB5BD" }}>{st.status === "DONE" ? "✓" : st.status === "SKIPPED" ? "–" : st.status === "ACTIVE" ? "●" : "○"}</span>
                    <span style={{ flex: "1 1 200px", color: st.status === "SKIPPED" || st.status === "CANCELLED" ? MUTED : DARK }}>
                      {st.kind === "CONDITION" ? `${st.title} — ${st.outcome === "YES" ? "oui" : st.outcome === "NO" ? "non" : "…"}` : st.title}
                      {st.doneByLabel ? <span style={{ color: MUTED }}> · {st.doneByLabel}</span> : null}
                    </span>
                    {st.status === "ACTIVE" && st.kind !== "CONDITION" && (
                      <button type="button" style={{ ...btn(), height: 30 }} disabled={busy} onClick={() => run(async () => { await io.post(`${routinesBase}/${r.id}/steps/${st.id}/complete`, {}); await load(); })}>Fait</button>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
