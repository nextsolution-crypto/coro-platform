"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import axios from "axios";
import { useParams, useRouter } from "next/navigation";
import AppLayout from "@/components/layout/AppLayout";
import InfoTip from "@/components/ui/InfoTip";
import api from "@/lib/api";
import { useAuthStore } from "@/stores/auth.store";
import { confirmAction, promptAction } from "@/lib/confirm-dialog";
import { toast } from "@/lib/toast";
import PlanDepartureModal, { DepartureMember } from "@/components/team/PlanDepartureModal";
import {
  DepartureInventory,
  DepartureSection,
  InventoryItem,
  SECTION_INFO,
  SECTION_ORDER,
  daysLeftLabel,
  formatDay,
} from "@/lib/advisor-departures";

const C = { text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD", line: "#E9ECEF", red: "#C0392B", bg: "#F8F9FA" };

function errorMessage(err: unknown, fallback: string) {
  return axios.isAxiosError(err) && typeof err.response?.data?.message === "string" ? err.response.data.message : fallback;
}

const dateLabel = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("fr-CA", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export default function DeparturePlanPage() {
  const { id: userId } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, isAuthenticated, initAuth } = useAuthStore();
  const [data, setData] = useState<DepartureInventory | null>(null);
  const [members, setMembers] = useState<DepartureMember[]>([]);
  const [loadError, setLoadError] = useState("");
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkTarget, setBulkTarget] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    initAuth();
  }, [initAuth]);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const [inv, users] = await Promise.all([
        api.get(`/advisor-departures/users/${userId}`),
        api.get("/users/organization"),
      ]);
      setData(inv.data);
      setMembers(users.data);
    } catch (err) {
      setLoadError(errorMessage(err, "Impossible de charger le plan de départ."));
    }
  }, [userId]);

  useEffect(() => {
    if (!isAuthenticated || !user) return;
    if (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
      router.push("/dashboard");
      return;
    }
    // L'authentification est la source externe qui déclenche le chargement.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [isAuthenticated, user, load, router]);

  const recipients = useMemo(
    () => members.filter((m) => m.isActive && m.id !== userId)
      .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "fr")),
    [members, userId],
  );
  const key = (section: DepartureSection, id: string) => `${section}:${id}`;

  const fillAll = (toUserId: string) => {
    if (!data || !toUserId) return;
    const next: Record<string, string> = { ...targets };
    for (const section of SECTION_ORDER) for (const item of data.sections[section]) next[key(section, item.id)] = toUserId;
    setTargets(next);
  };

  const runSection = async (section: DepartureSection, onlyKeys?: Set<string>) => {
    if (!data) return { ok: 0, failed: 0 };
    const items = data.sections[section]
      .filter((i) => targets[key(section, i.id)] && (!onlyKeys || onlyKeys.has(key(section, i.id))))
      .map((i) => ({ id: i.id, toUserId: targets[key(section, i.id)] }));
    if (!items.length) return { ok: 0, failed: 0 };
    try {
      const res = await api.post(`/advisor-departures/users/${userId}/reassign`, { section, items });
      const results: Array<{ id: string; ok: boolean; error?: string }> = res.data?.results ?? [];
      setErrors((cur) => {
        const next = { ...cur };
        for (const r of results) {
          if (r.ok) delete next[key(section, r.id)];
          else next[key(section, r.id)] = r.error || "Réattribution impossible";
        }
        return next;
      });
      return { ok: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
    } catch (err) {
      const message = errorMessage(err, "Réattribution impossible");
      setErrors((cur) => {
        const next = { ...cur };
        for (const i of items) next[key(section, i.id)] = message;
        return next;
      });
      return { ok: 0, failed: items.length };
    }
  };

  const reassignSection = async (section: DepartureSection) => {
    setBusy(section);
    const { ok, failed } = await runSection(section);
    await load();
    setBusy(null);
    if (ok) toast(`${ok} élément(s) réattribué(s).`, "success");
    if (failed) toast(`${failed} élément(s) à revoir : voyez le message sur la ligne.`, "error");
  };

  const plannedCount = data
    ? SECTION_ORDER.reduce((n, s) => n + data.sections[s].filter((i) => targets[key(s, i.id)]).length, 0)
    : 0;

  const reassignAll = async () => {
    if (!data || !plannedCount) return;
    const ok = await confirmAction({
      title: "Tout réattribuer",
      message: `${plannedCount} élément(s) seront réattribués, section par section (habilitations d’abord). Les lignes en conflit restent signalées sans bloquer les autres.`,
      confirmLabel: "Réattribuer",
      danger: false,
    });
    if (!ok) return;
    setBusy("all");
    let moved = 0;
    let failed = 0;
    for (const section of SECTION_ORDER) {
      const r = await runSection(section);
      moved += r.ok;
      failed += r.failed;
    }
    await load();
    setBusy(null);
    toast(`${moved} élément(s) réattribué(s)${failed ? ` · ${failed} à revoir` : ""}.`, failed ? "error" : "success");
  };

  const cancelDeparture = async () => {
    const ok = await confirmAction({
      title: "Annuler le départ",
      message: "Le départ planifié est annulé : plus de rappels, et le conseiller redevient disponible dans le Planner. Ce qui a déjà été réattribué le reste.",
      confirmLabel: "Annuler le départ",
    });
    if (!ok) return;
    try {
      await api.post(`/advisor-departures/users/${userId}/cancel`);
      toast("Départ annulé.", "success");
      await load();
    } catch (err) {
      toast(errorMessage(err, "Le départ n’a pas pu être annulé."), "error");
    }
  };

  const deactivate = async () => {
    if (!data) return;
    const reason = await promptAction({
      title: "Désactiver le membre",
      message: "Indiquez le motif de la désactivation. Ce motif sera conservé dans le journal d’audit.",
      label: "Motif",
      confirmLabel: "Désactiver",
      required: true,
    });
    if (reason === null || !reason.trim()) return;
    try {
      await api.put(`/users/organization/${userId}/active`, { isActive: false, reason: reason.trim() });
      toast(`${data.advisor.name} est désactivé.`, "success");
      router.push("/settings/users");
    } catch (err) {
      toast(errorMessage(err, "Impossible de désactiver ce membre."), "error");
    }
  };

  if (loadError) {
    return (
      <AppLayout>
        <div role="alert" className="rounded-md p-4" style={{ backgroundColor: "#FDEDEC", color: "#922B21" }}>
          <p>{loadError}</p>
          <button type="button" onClick={() => void load()} className="mt-3 rounded px-4 py-2 text-white" style={{ backgroundColor: C.red }}>Réessayer</button>
        </div>
      </AppLayout>
    );
  }
  if (!data) {
    return <AppLayout><p className="py-12 text-center text-sm animate-pulse" style={{ color: C.faint }}>Chargement…</p></AppLayout>;
  }

  const select: React.CSSProperties = { border: "1px solid #DEE2E6", borderRadius: 4, padding: "8px 10px", fontSize: 13, color: C.text, backgroundColor: "#FFFFFF", minHeight: 40 };
  const cell: React.CSSProperties = { padding: "10px 12px", borderBottom: `1px solid ${C.line}`, verticalAlign: "middle" };
  const d = data.departure;
  const el = data.elsewhere;
  const elsewhereLines = [
    el.securityShifts ? `${el.securityShifts} quart(s) au Poste de sécurité dont il est responsable` : "",
    el.securityFollowUps ? `${el.securityFollowUps} suivi(s) ouvert(s) au Poste de sécurité` : "",
  ].filter(Boolean);
  const endingLines = [
    el.securityBuildingAccess ? `accès au Poste de sécurité de ${el.securityBuildingAccess} bâtiment(s)` : "",
    el.displayPermissions ? "droits CORO Display" : "",
    el.planningCoordinator ? "rôle de coordination de la planification" : "",
  ].filter(Boolean);

  return (
    <AppLayout>
      <Link href="/settings/users" className="text-sm" style={{ color: C.muted }}>← Équipe</Link>
      <div className="mt-3 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold" style={{ color: C.text }}>Plan de départ — {data.advisor.name} <InfoTip text="Tout ce qui est encore rattaché au conseiller, à confier à ses collègues avant son départ." manual="depart-conseiller" /></h2>
          {d ? (
            <p className="text-sm mt-1" style={{ color: C.muted }}>
              Dernier jour : <strong style={{ color: C.text }}>{formatDay(d.lastDay)}</strong> ({daysLeftLabel(d.daysLeft)})
              {d.defaultReplacementName ? <> · Remplaçant par défaut : <strong style={{ color: C.text }}>{d.defaultReplacementName}</strong></> : null}
            </p>
          ) : (
            <p className="text-sm mt-1" style={{ color: C.muted }}>
              {data.advisor.isActive ? "Aucun départ planifié. Vous pouvez quand même réattribuer ce qui lui est rattaché." : "Compte désactivé. Réattribuez ce qui lui est encore rattaché."}
            </p>
          )}
        </div>
        {data.advisor.isActive && (
          <div className="flex flex-col sm:flex-row gap-2">
            <button type="button" onClick={() => setEditing(true)} className="text-sm font-medium px-4 rounded"
              style={{ minHeight: 40, border: `1px solid ${C.red}`, color: C.red, backgroundColor: "#FFFFFF" }}>
              {d ? "Modifier le départ" : "Planifier le départ"}
            </button>
            {d && (
              <button type="button" onClick={() => void cancelDeparture()} className="text-sm font-medium px-4 rounded"
                style={{ minHeight: 40, border: "1px solid #DEE2E6", color: C.muted, backgroundColor: "#FFFFFF" }}>
                Annuler le départ
              </button>
            )}
          </div>
        )}
      </div>

      {/* Résumé et remplissage rapide */}
      <div className="mt-5 rounded-md p-4 flex flex-col md:flex-row md:items-center gap-3" style={{ backgroundColor: "#FFFFFF", border: `1px solid ${C.line}` }}>
        <p className="text-sm flex-1" style={{ color: C.text }}>
          {data.total === 0
            ? <><strong>Tout est réattribué.</strong> Rien ne reste à son nom.</>
            : <><strong>{data.total} élément{data.total > 1 ? "s" : ""}</strong> encore rattaché{data.total > 1 ? "s" : ""} à {data.advisor.name}.</>}
        </p>
        {data.total > 0 && (
          <>
            <select aria-label="Tout attribuer à" style={select} defaultValue=""
              onChange={(e) => { fillAll(e.target.value); e.target.value = ""; }}>
              <option value="">Tout attribuer à…</option>
              {d?.defaultReplacementUserId && <option value={d.defaultReplacementUserId}>{d.defaultReplacementName} (remplaçant par défaut)</option>}
              {recipients.filter((r) => r.id !== d?.defaultReplacementUserId).map((r) => <option key={r.id} value={r.id}>{r.firstName} {r.lastName}</option>)}
            </select>
            <button type="button" onClick={() => void reassignAll()} disabled={!plannedCount || busy !== null}
              className="text-sm font-medium px-4 rounded text-white disabled:opacity-50" style={{ minHeight: 40, backgroundColor: C.red }}>
              {busy === "all" ? "Réattribution…" : `Tout réattribuer (${plannedCount})`}
            </button>
          </>
        )}
        {data.total === 0 && data.advisor.isActive && (
          <button type="button" onClick={() => void deactivate()} className="text-sm font-medium px-4 rounded text-white"
            style={{ minHeight: 40, backgroundColor: C.red }}>
            Désactiver le compte
          </button>
        )}
      </div>

      {(elsewhereLines.length > 0 || endingLines.length > 0) && (
        <div className="mt-4 rounded-md p-4 text-sm" style={{ backgroundColor: "#FEF9E7", border: "1px solid #FAD7A0", color: "#7D6608" }}>
          {elsewhereLines.length > 0 && (
            <p>À régler dans le <Link href="/security-workstation" style={{ textDecoration: "underline" }}>Poste de sécurité</Link> : {elsewhereLines.join(" · ")}.</p>
          )}
          {endingLines.length > 0 && (
            <p className={elsewhereLines.length ? "mt-1" : ""}>Prennent fin à la désactivation du compte : {endingLines.join(", ")}.</p>
          )}
        </div>
      )}

      {SECTION_ORDER.filter((s) => data.sections[s].length > 0).map((section) => {
        const items = data.sections[section];
        const info = SECTION_INFO[section];
        const sectionKeys = items.map((i) => key(section, i.id));
        const allSel = sectionKeys.every((k) => selected.has(k));
        const planned = items.filter((i) => targets[key(section, i.id)]).length;
        return (
          <section key={section} className="mt-6 rounded-md overflow-hidden" style={{ backgroundColor: "#FFFFFF", border: `1px solid ${C.line}` }}>
            <div className="p-4" style={{ borderBottom: `1px solid ${C.line}` }}>
              <h3 className="font-semibold" style={{ color: C.text }}>{info.title} <span style={{ color: C.faint, fontWeight: 400 }}>({items.length})</span></h3>
              <p className="text-xs mt-1" style={{ color: C.muted }}>{info.help}</p>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 px-4 py-3" style={{ backgroundColor: C.bg, borderBottom: `1px solid ${C.line}` }}>
              <span className="text-sm" style={{ color: "#495057" }}>
                {sectionKeys.filter((k) => selected.has(k)).length} sélectionné(s) — attribuer à
              </span>
              <select aria-label={`Attribuer la sélection (${info.title})`} style={select} value={bulkTarget[section] ?? ""}
                onChange={(e) => setBulkTarget((cur) => ({ ...cur, [section]: e.target.value }))}>
                <option value="">Choisir un conseiller</option>
                {recipients.map((r) => <option key={r.id} value={r.id}>{r.firstName} {r.lastName}</option>)}
              </select>
              <button type="button" className="text-sm font-medium px-3 rounded disabled:opacity-50"
                disabled={!bulkTarget[section] || !sectionKeys.some((k) => selected.has(k))}
                style={{ minHeight: 40, border: `1px solid ${C.red}`, color: C.red, backgroundColor: "#FFFFFF" }}
                onClick={() => {
                  const to = bulkTarget[section];
                  setTargets((cur) => {
                    const next = { ...cur };
                    for (const k of sectionKeys) if (selected.has(k)) next[k] = to;
                    return next;
                  });
                  setSelected((cur) => new Set([...Array.from(cur)].filter((k) => !sectionKeys.includes(k))));
                }}>
                Appliquer à la sélection
              </button>
              <div className="sm:ml-auto">
                <button type="button" onClick={() => void reassignSection(section)} disabled={!planned || busy !== null}
                  className="text-sm font-medium px-4 rounded text-white disabled:opacity-50" style={{ minHeight: 40, backgroundColor: C.red }}>
                  {busy === section ? "Réattribution…" : `Réattribuer (${planned})`}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm" style={{ minWidth: 720 }}>
                <thead>
                  <tr>
                    <th style={{ ...cell, width: 44 }}>
                      <input type="checkbox" aria-label={`Tout sélectionner (${info.title})`} checked={allSel}
                        onChange={() => setSelected((cur) => {
                          const next = new Set(cur);
                          for (const k of sectionKeys) { if (allSel) next.delete(k); else next.add(k); }
                          return next;
                        })} />
                    </th>
                    {["Élément", "Date", "Nouveau responsable"].map((h) => (
                      <th key={h} className="text-left text-xs font-semibold uppercase tracking-wide" style={{ ...cell, color: C.muted }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map((item: InventoryItem) => {
                    const k = key(section, item.id);
                    return (
                      <tr key={k} style={{ backgroundColor: errors[k] ? "#FDEDEC" : targets[k] ? "#FDF2F1" : "#FFFFFF" }}>
                        <td style={cell}>
                          <input type="checkbox" aria-label={`Sélectionner ${item.label}`} checked={selected.has(k)}
                            onChange={() => setSelected((cur) => { const n = new Set(cur); if (n.has(k)) n.delete(k); else n.add(k); return n; })} />
                        </td>
                        <td style={cell}>
                          <p className="font-semibold" style={{ color: C.text }}>
                            {item.label}
                            {item.role && <span className="ml-2 text-xs font-normal" style={{ color: C.muted }}>{item.role === "LEAD" ? "Responsable" : "Soutien"}</span>}
                          </p>
                          <p className="text-xs mt-0.5" style={{ color: C.muted }}>{item.detail}</p>
                          {errors[k] && <p className="text-xs mt-1" style={{ color: C.red }}>{errors[k]}</p>}
                        </td>
                        <td style={{ ...cell, color: "#495057", whiteSpace: "nowrap" }}>{section === "projects" || section === "clientTeams" || section === "eligibilities" ? "—" : dateLabel(item.date)}</td>
                        <td style={{ ...cell, width: 260 }}>
                          <select aria-label={`Nouveau responsable de ${item.label}`} style={{ ...select, width: "100%" }} value={targets[k] ?? ""}
                            onChange={(e) => setTargets((cur) => ({ ...cur, [k]: e.target.value }))}>
                            <option value="">Ne pas réattribuer</option>
                            {recipients.map((r) => <option key={r.id} value={r.id}>{r.firstName} {r.lastName}</option>)}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      {editing && (
        <PlanDepartureModal
          advisor={{ id: data.advisor.id, firstName: data.advisor.name, lastName: "", isActive: data.advisor.isActive }}
          members={members}
          initial={d ? { lastDay: d.lastDay, defaultReplacementUserId: d.defaultReplacementUserId, reason: d.reason } : null}
          onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); void load(); }}
        />
      )}
      {busy && <span className="sr-only" aria-live="polite">Réattribution en cours</span>}
      <p className="mt-6 text-xs" style={{ color: C.faint }}>
        Chaque réattribution est notée au journal d’audit. Les nouveaux responsables sont avisés. Les éléments terminés (tâches faites, heures saisies, rapports signés) restent au nom de {data.advisor.name} pour l’historique.
      </p>
    </AppLayout>
  );
}
