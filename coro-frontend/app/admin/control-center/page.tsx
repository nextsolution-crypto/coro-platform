"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";
import {
  BarChart,
  CHART,
  Gauge,
  Legend,
  LineChart,
  Sparkline,
} from "@/components/admin/cockpit/CockpitCharts";

/* ─── Types (miroir de GET /admin/v1/control-center/cockpit) ─────────────── */
type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
type Todo = { key: string; severity: Severity; category: string; title: string; detail?: string; href?: string; count?: number };
type Probe<T> = ({ available: true; measuredAt: string } & T) | { available: false; reason: string; measuredAt: string };
type Job = { key: string; label: string; critical: boolean; status: "OK" | "LATE" | "FAILING" | "WAITING"; lastSucceededAt: string | null; lastFailedAt: string | null; lastError: string | null; expectedEveryMinutes: number };
type OrgRow = {
  id: string; name: string; relationship: string | null; status: "ACTIF" | "RALENTI" | "NOUVEAU" | "DÉCROCHE";
  lastAdvisorActivityAt: string | null; lastClientActivityAt: string | null; idleDays: number | null;
  activeAdvisors30d: number; clientDocumentViews30d: number; clientLogins90d: number; activeProjects: number;
  approvedDocuments90d: number; users: number; clients: number; buildings: number;
};
type Cockpit = {
  asOf: string;
  todos: Todo[];
  alerts: {
    deliveries: { sent30d: number; failed30d: number; successRate30d: number | null; realIncidentFailed24h: number; exerciseFailed24h: number; populationFailed24h: number; stuck: number; series30d: Array<{ day: string; sent: number; failed: number }> };
    invitations: { failed30d: number; stuck: number };
    approvalNotificationsFailed30d: number;
    displays: { active: number; offline: number; offlineList: Array<{ building: string; organization: string; lastSeenAt: string | null }> };
    kiosks: { active: number; offline: number; offlineList: Array<{ building: string; organization: string; lastSeenAt: string | null }> };
    jobs: Job[];
  };
  money: {
    siteCompliance?: Array<{ organizationId: string; organization: string; reference: string; contractedSites: number; activeBuildings: number; overage: number }>;
    mrrMinor: number; arrMinor: number; activeSubscriptions: number; pastDueSubscriptions: number;
    invoices: { toIssueCount: number; toIssueMinor: number; overdueCount: number; overdueMinor: number; outstandingMinor: number };
    renewals90d: Array<{ organization: string; organizationId: string; at: string; mrrMinor: number }>;
    pipeline: { openProposals: number; firstYearMinor: number; annualMinor: number; prospectsActive: number; conversions90d: number; proposals: Array<{ id: string; reference: string; title: string; validUntil: string | null; firstYearMinor: number }> };
    series12m: Array<{ month: string; mrrMinor: number; invoicedMinor: number; paidMinor: number; newProspects: number }>;
  };
  clients: {
    activeAdvisors7d: number; activeAdvisors30d: number; activeClientUsers30d: number; documentViews30d: number;
    byStatus: Record<string, number>; organizations: OrgRow[];
    series90d: Array<{ day: string; activeAdvisors: number; advisorLogins: number; clientLogins: number; documentViews: number; activeClientUsers: number }>;
  };
  support: { open: number; overdueFirstResponse: number; waitingOnUs24h: number; newFeedback: number; series30d: Array<{ day: string; opened: number }> };
  platform: {
    release: { commit: string | null; shortCommit: string | null; builtAt: string | null; processStartedAt: string; uptimeSeconds: number; node: string; memoryRssBytes: number };
    certificates?: Array<
      | { key: string; label: string; available: true; subject: string; issuer: string; notAfter: string; daysLeft: number }
      | { key: string; label: string; available: false; reason: string }
    >;
    database: Probe<{ sizeBytes: number }>;
    storage: Probe<{ usedBytes: number; limitBytes: number; objectCount: number; partial: boolean }>;
    backups: Probe<{ lastBackupAt: string | null; lastBackupBytes: number | null; backupCount: number }>;
    brevo: Probe<{ smsCredits: number | null; emailCredits: number | null; plan: string | null }>;
    ai: { calls30d: number; coroCalls30d: number; webCalls30d: number; tokens30d: number; failures30d: number; series30d: Array<{ day: string; coroCalls: number; webCalls: number; tokens: number; failures: number }> };
  };
  security: {
    mfaPolicy: string; loginFailed24h: number; platformLoginFailed24h: number; clientLoginFailed24h: number; mfaFailed24h: number;
    peakFailuresPerHour48h: number; trustedDevicesNew7d: number;
    superAdmins: Array<{ name: string; isActive: boolean; lastSessionAt: string | null }>;
    recentAdminActions: Array<{ id: string; action: string; targetType: string; targetLabel: string | null; createdAt: string }>;
    series48h: Array<{ hour: string; failures: number }>;
  };
};
type WatchSettings = {
  settings: { digestEnabled: boolean; digestHourLocal: number; criticalSmsEnabled: boolean };
  recipients: { emailRecipients: number; smsRecipients: number; missingPhone: string[]; myPhoneMasked: string | null };
};

/* ─── Mise en forme ───────────────────────────────────────────────────────── */
const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD" };
const money = (minor: number) => (minor / 100).toLocaleString("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
const moneyCompact = (minor: number) => {
  const v = minor / 100;
  return v >= 10_000 ? `${Math.round(v / 1000).toLocaleString("fr-CA")} k$` : `${Math.round(v).toLocaleString("fr-CA")} $`;
};
const bytes = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toLocaleString("fr-CA", { maximumFractionDigits: 1 })} Go` : `${Math.round(b / 1024 ** 2).toLocaleString("fr-CA")} Mo`);
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "short" });
const shortMonth = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("fr-CA", { month: "short", year: "2-digit" });
const dateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("fr-CA", { dateStyle: "medium", timeStyle: "short" }) : "—");
function ago(iso: string | null) {
  if (!iso) return "jamais";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "à l’instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `il y a ${h} h`;
  return `il y a ${Math.round(h / 24)} j`;
}
function duration(seconds: number) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  return d ? `${d} j ${h} h` : `${h} h ${Math.floor((seconds % 3600) / 60)} min`;
}

const SEVERITY: Record<Severity, { label: string; color: string; bg: string; icon: string }> = {
  CRITICAL: { label: "Critique", color: "#FFFFFF", bg: "#C0392B", icon: "⛔" },
  HIGH: { label: "Important", color: "#8A4B0F", bg: "#FDEBD3", icon: "▲" },
  MEDIUM: { label: "À faire", color: "#2C3E50", bg: "#E9ECEF", icon: "●" },
  LOW: { label: "Info", color: "#6C757D", bg: "#F1F3F5", icon: "i" },
};
const JOB_STATUS: Record<Job["status"], { label: string; color: string; icon: string }> = {
  OK: { label: "À l’heure", color: CHART.good, icon: "✓" },
  WAITING: { label: "En attente", color: C.faint, icon: "…" },
  LATE: { label: "En retard", color: CHART.warning, icon: "!" },
  FAILING: { label: "En échec", color: CHART.critical, icon: "✕" },
};
const ORG_STATUS: Record<OrgRow["status"], { label: string; color: string; bg: string }> = {
  ACTIF: { label: "Actif", color: "#1E7B47", bg: "#E8F5E9" },
  RALENTI: { label: "Ralenti", color: "#8A4B0F", bg: "#FDEBD3" },
  NOUVEAU: { label: "Nouveau", color: "#1F5FA8", bg: "#E3F0FC" },
  DÉCROCHE: { label: "Décroche", color: "#FFFFFF", bg: "#C0392B" },
};
const VERBS: Record<string, string> = {
  CREATED: "créé", UPDATED: "modifié", CHANGED: "modifié", ARCHIVED: "archivé", APPROVED: "approuvé", SUBMITTED: "soumis",
  PUBLISHED: "publié", REVOKED: "révoqué", ACTIVATED: "activé", ENABLED: "activé", DISABLED: "désactivé", SUSPENDED: "suspendu",
  RESTORED: "rétabli", DELETED: "supprimé", COMPLETED: "terminé", GRANTED: "accordé", PREPARED: "préparé", SIGNED: "signé",
  ACCEPTED: "accepté", REJECTED: "refusé", RESET: "remis à zéro",
};
function describeAction(a: { action: string; targetType: string; targetLabel: string | null }) {
  const verb = VERBS[a.action.split("_").pop() ?? ""];
  const subject = a.targetLabel || a.targetType.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
  return `${subject} — ${verb ?? a.action.toLowerCase().replace(/_/g, " ")}`;
}

/* ─── Briques visuelles ───────────────────────────────────────────────────── */
function Card({ title, subtitle, id, action, children, className }: { title: string; subtitle?: string; id?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} className={className} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18, minWidth: 0 }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: C.text }}>{title}</h2>
          {subtitle && <p style={{ margin: "2px 0 0", fontSize: 12, color: C.muted }}>{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Kpi({ label, value, hint, trend, tone, href }: { label: string; value: string; hint?: string; trend?: React.ReactNode; tone?: "critical" | "warning" | "good"; href?: string }) {
  const color = tone === "critical" ? CHART.critical : tone === "warning" ? CHART.warning : tone === "good" ? CHART.good : C.text;
  const body = (
    <div style={{ background: C.card, border: `1px solid ${tone === "critical" ? CHART.critical : C.border}`, borderRadius: 6, padding: "12px 14px", height: "100%", minWidth: 0 }}>
      <div style={{ fontSize: 12, color: C.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 8, marginTop: 6 }}>
        <div style={{ fontSize: 26, fontWeight: 700, color, lineHeight: 1.1, whiteSpace: "nowrap" }}>{value}</div>
        {trend}
      </div>
      {hint && <div style={{ fontSize: 11, color: C.faint, marginTop: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{hint}</div>}
    </div>
  );
  return href ? <Link href={href} style={{ textDecoration: "none" }}>{body}</Link> : body;
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "critical" | "warning" | "good" }) {
  const color = tone === "critical" ? CHART.critical : tone === "warning" ? CHART.warning : tone === "good" ? CHART.good : C.text;
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 11, color: C.muted }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 700, color }}>{value}</div>
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "critical" | "warning" | "good" }) {
  const color = tone === "critical" ? CHART.critical : tone === "warning" ? CHART.warning : tone === "good" ? CHART.good : C.text;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "5px 0", borderBottom: "1px solid #F1F3F5", fontSize: 13 }}>
      <span style={{ color: C.muted }}>{label}</span>
      <span style={{ fontWeight: 600, color, textAlign: "right" }}>{value}</span>
    </div>
  );
}

function Unavailable({ reason }: { reason: string }) {
  return <span style={{ color: C.faint, fontWeight: 400 }} title={reason}>non mesuré</span>;
}

function JobList({ jobs }: { jobs: Job[] }) {
  return (
    <div className="cc-jobs">
      {jobs.map((j) => {
        const s = JOB_STATUS[j.status];
        return (
          <div key={j.key} title={j.lastError ?? undefined} style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "4px 0", borderBottom: "1px solid #F1F3F5", fontSize: 12 }}>
            <span aria-hidden="true" style={{ flexShrink: 0, width: 16, height: 16, borderRadius: 8, background: s.color, color: "#fff", fontSize: 10, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{s.icon}</span>
            <span style={{ minWidth: 0 }}>
              <span style={{ display: "block", color: C.text, fontWeight: j.critical ? 600 : 400 }}>{j.label}{j.critical ? " ★" : ""}</span>
              <span style={{ color: j.status === "OK" ? C.muted : s.color }}>
                {s.label}
                {j.status === "WAITING" ? " (depuis le redémarrage)" : ` · ${ago(j.lastSucceededAt)}`}
              </span>
              {j.status === "FAILING" && j.lastError && <span style={{ display: "block", color: CHART.critical }}>{j.lastError}</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ─── Réglages de la veille ───────────────────────────────────────────────── */
function WatchPanel({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<WatchSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [phone, setPhone] = useState("");
  const reload = useCallback(() => {
    api.get<WatchSettings>("/admin/v1/control-center/watch-settings").then((r) => setData(r.data)).catch(() => setMessage("Réglages indisponibles."));
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  const savePhone = async () => {
    setBusy(true);
    try {
      await api.put("/admin/v1/control-center/watch-settings", { myMobilePhone: phone });
      setPhone("");
      setMessage(phone.trim() ? "Cellulaire enregistré pour les SMS critiques." : "Cellulaire retiré.");
      reload();
    } catch (err: unknown) {
      const text = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setMessage(text || "Numéro refusé.");
    } finally {
      setBusy(false);
    }
  };
  const save = async (patch: Partial<WatchSettings["settings"]>) => {
    if (!data) return;
    setBusy(true);
    try {
      const r = await api.put("/admin/v1/control-center/watch-settings", patch);
      setData({ ...data, settings: { ...data.settings, ...r.data } });
      setMessage("Réglage enregistré.");
    } catch {
      setMessage("Réglage refusé.");
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    setBusy(true);
    setMessage("");
    try {
      const r = await api.post<{ sent: number }>("/admin/v1/control-center/digest/test");
      setMessage(r.data.sent ? "Résumé envoyé à votre adresse courriel." : "Le résumé n’a pas pu être envoyé (vérifiez la configuration Brevo).");
    } catch {
      setMessage("Envoi refusé (2 essais par minute au plus).");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="watch-title" onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(44,62,80,0.45)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, borderRadius: 6, padding: 24, width: "100%", maxWidth: 520 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 id="watch-title" style={{ margin: 0, fontSize: 18, color: C.text }}>Veille du centre de contrôle</h2>
          <button type="button" onClick={onClose} style={{ border: `1px solid ${C.border}`, background: "#fff", borderRadius: 4, padding: "4px 10px", color: C.muted, cursor: "pointer" }}>Fermer</button>
        </div>
        {!data ? (
          <p style={{ color: C.muted, fontSize: 14 }}>{message || "Chargement…"}</p>
        ) : (
          <div style={{ display: "grid", gap: 16, marginTop: 16, fontSize: 14, color: C.text }}>
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <input type="checkbox" checked={data.settings.digestEnabled} disabled={busy} onChange={(e) => void save({ digestEnabled: e.target.checked })} />
              <span>
                <strong>Résumé quotidien par courriel</strong>
                <br />
                <span style={{ color: C.muted, fontSize: 13 }}>
                  Chaque matin à{" "}
                  <select value={data.settings.digestHourLocal} disabled={busy || !data.settings.digestEnabled} onChange={(e) => void save({ digestHourLocal: Number(e.target.value) })} style={{ border: `1px solid ${C.border}`, borderRadius: 4, padding: "2px 4px" }}>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{`${h} h`}</option>
                    ))}
                  </select>{" "}
                  (heure de Montréal), à {data.recipients.emailRecipients} super admin(s).
                </span>
              </span>
            </label>
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <input type="checkbox" checked={data.settings.criticalSmsEnabled} disabled={busy} onChange={(e) => void save({ criticalSmsEnabled: e.target.checked })} />
              <span>
                <strong>SMS seulement pour le critique</strong>
                <br />
                <span style={{ color: C.muted, fontSize: 13 }}>
                  Alerte d’incident réel non livrée, alertes bloquées, tâche d’envoi arrêtée, crédit SMS presque épuisé. Au plus un SMS par cause toutes les 6 heures. Panne complète du serveur : surveillance externe toutes les 10 minutes.
                </span>
              </span>
            </label>
            <div style={{ display: "grid", gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                Mon cellulaire pour les SMS critiques {data.recipients.myPhoneMasked ? <span style={{ color: C.muted, fontWeight: 400 }}>(actuel : {data.recipients.myPhoneMasked})</span> : <span style={{ color: CHART.warning, fontWeight: 400 }}>(aucun)</span>}
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                <input type="tel" inputMode="tel" autoComplete="tel" placeholder="514 555-0199" value={phone} onChange={(e) => setPhone(e.target.value)} style={{ flex: 1, border: `1px solid ${C.border}`, borderRadius: 4, padding: "6px 8px", fontSize: 14 }} />
                <button type="button" disabled={busy} onClick={() => void savePhone()} style={{ border: `1px solid ${C.border}`, background: "#fff", borderRadius: 4, padding: "6px 12px", fontWeight: 600, cursor: "pointer" }}>
                  Enregistrer
                </button>
              </div>
            </div>
            {data.recipients.missingPhone.length > 0 && (
              <p style={{ margin: 0, padding: 10, borderRadius: 4, background: "#FDEBD3", color: "#8A4B0F", fontSize: 13 }}>
                Aucun cellulaire valide pour : {data.recipients.missingPhone.join(", ")}. Chaque super admin enregistre son propre numéro ci-dessus.
              </p>
            )}
            <div>
              <button type="button" disabled={busy} onClick={() => void test()} style={{ background: C.red, color: "#fff", border: "none", borderRadius: 4, padding: "8px 14px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>
                M’envoyer le résumé maintenant
              </button>
            </div>
            {message && <p role="status" style={{ margin: 0, color: C.muted, fontSize: 13 }}>{message}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

/* ─── Page ─────────────────────────────────────────────────────────────────── */
export default function ControlCenterPage() {
  const [data, setData] = useState<Cockpit>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [watchOpen, setWatchOpen] = useState(false);
  const [orgFilter, setOrgFilter] = useState<"ALL" | OrgRow["status"]>("ALL");

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    try {
      const r = await api.get<Cockpit>(`/admin/v1/control-center/cockpit${refresh ? "?refresh=1" : ""}`);
      setData(r.data);
      setError("");
    } catch {
      setError("Centre de contrôle indisponible.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const timer = window.setInterval(() => void load(), 5 * 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [load]);

  const derived = useMemo(() => {
    if (!data) return null;
    const d = data;
    const critical = d.todos.filter((t) => t.severity === "CRITICAL").length;
    const offline = d.alerts.kiosks.offline + d.alerts.displays.offline;
    const equipped = d.alerts.kiosks.active + d.alerts.displays.active;
    const storageRatio = d.platform.storage.available ? d.platform.storage.usedBytes / d.platform.storage.limitBytes : null;
    const jobs = [...d.alerts.jobs].sort((a, b) => {
      const rank = { FAILING: 0, LATE: 1, OK: 2, WAITING: 3 } as const;
      return rank[a.status] - rank[b.status] || Number(b.critical) - Number(a.critical);
    });
    const jobsToShow = jobs.filter((j) => j.status === "FAILING" || j.status === "LATE" || j.critical);
    const jobsOther = jobs.filter((j) => !jobsToShow.includes(j));
    const jobsOk = jobs.filter((j) => j.status === "OK").length;
    const jobsWaiting = jobs.filter((j) => j.status === "WAITING").length;
    const jobsBad = jobs.length - jobsOk - jobsWaiting;
    return { critical, offline, equipped, storageRatio, jobs, jobsToShow, jobsOther, jobsOk, jobsWaiting, jobsBad };
  }, [data]);

  return (
    <AppLayout>
      <style>{`
        .cc-page { background: ${C.bg}; min-height: 100%; padding: 20px 24px 40px; }
        .cc-kpis { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); }
        .cc-grid { display: grid; gap: 16px; grid-template-columns: repeat(12, minmax(0, 1fr)); margin-top: 16px; }
        .cc-s3 { grid-column: span 3; } .cc-s4 { grid-column: span 4; } .cc-s5 { grid-column: span 5; }
        .cc-s6 { grid-column: span 6; } .cc-s7 { grid-column: span 7; } .cc-s8 { grid-column: span 8; } .cc-s12 { grid-column: span 12; }
        .cc-two { display: grid; gap: 16px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .cc-stats { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); margin: 4px 0 12px; }
        .cc-table { width: 100%; border-collapse: collapse; font-size: 13px; }
        .cc-table th { text-align: left; font-weight: 600; color: ${C.muted}; font-size: 12px; padding: 6px 8px; border-bottom: 1px solid ${C.border}; white-space: nowrap; }
        .cc-table td { padding: 7px 8px; border-bottom: 1px solid #F1F3F5; color: ${C.text}; white-space: nowrap; }
        .cc-table tr:hover td { background: #FAFBFC; }
        .cc-num { text-align: right !important; font-variant-numeric: tabular-nums; }
        .cc-jobs { display: grid; gap: 2px 16px; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
        @media (max-width: 1599px) {
          .cc-s3, .cc-s4, .cc-s5 { grid-column: span 6; } .cc-s7, .cc-s8 { grid-column: span 12; }
        }
        @media (max-width: 1099px) {
          .cc-s3, .cc-s4, .cc-s5, .cc-s6, .cc-s7, .cc-s8 { grid-column: span 12; }
          .cc-two { grid-template-columns: minmax(0, 1fr); }
          .cc-page { padding: 14px 12px 32px; }
        }
      `}</style>
      <div className="cc-page">
        <header style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 12, marginBottom: 16 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: C.text }}>Centre de contrôle</h1>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted }}>
              {data ? (
                <>
                  Mis à jour {new Date(data.asOf).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit" })} · actualisation automatique toutes les 5 min
                  {data.platform.release.shortCommit && <> · version {data.platform.release.shortCommit}</>}
                </>
              ) : (
                "Tout CORO d’un coup d’œil : ce qu’il faut faire, l’argent, les clients, les alertes, la plateforme et la sécurité."
              )}
            </p>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={() => setWatchOpen(true)} style={{ border: `1px solid ${C.border}`, background: "#fff", borderRadius: 4, padding: "8px 14px", color: C.text, fontWeight: 600, cursor: "pointer" }}>
              Veille (courriel, SMS)
            </button>
            <button type="button" disabled={loading} onClick={() => void load(true)} style={{ background: C.red, color: "#fff", border: "none", borderRadius: 4, padding: "8px 14px", fontWeight: 600, cursor: "pointer", opacity: loading ? 0.6 : 1 }}>
              {loading ? "Actualisation…" : "Actualiser"}
            </button>
          </div>
        </header>

        {error && <p role="alert" style={{ background: "#FDEDEC", color: C.red, padding: 12, borderRadius: 6 }}>{error}</p>}
        {!data && !error && <p style={{ color: C.muted }}>Chargement du centre de contrôle…</p>}

        {data && derived && (
          <>
            {/* ── Tuiles ─────────────────────────────────────────────── */}
            <div className="cc-kpis">
              <Kpi label="À faire maintenant" value={String(data.todos.length)} hint={derived.critical ? `${derived.critical} critique(s)` : "aucun point critique"} tone={derived.critical ? "critical" : data.todos.length ? undefined : "good"} />
              <Kpi label="Revenu mensuel récurrent" value={money(data.money.mrrMinor)} hint={`${data.money.activeSubscriptions} abonnement(s) actif(s)`} trend={<Sparkline values={data.money.series12m.map((m) => m.mrrMinor)} />} href="#argent" />
              <Kpi label="Revenu annuel récurrent" value={money(data.money.arrMinor)} hint={`${data.money.pipeline.openProposals} offre(s) en cours`} href="#argent" />
              <Kpi label="Conseillers actifs (7 j)" value={String(data.clients.activeAdvisors7d)} hint={`${data.clients.activeAdvisors30d} sur 30 jours`} trend={<Sparkline values={data.clients.series90d.slice(-30).map((d) => d.activeAdvisors)} />} href="#clients" />
              <Kpi label="Consultations clients (30 j)" value={String(data.clients.documentViews30d)} hint="documents ouverts dans le portail" trend={<Sparkline values={data.clients.series90d.slice(-30).map((d) => d.documentViews)} color={CHART.series[2]} />} href="#clients" />
              <Kpi
                label="Alertes livrées (30 j)"
                value={data.alerts.deliveries.successRate30d === null ? "—" : `${data.alerts.deliveries.successRate30d} %`}
                hint={data.alerts.deliveries.successRate30d === null ? "aucun envoi d’urgence" : `${data.alerts.deliveries.failed30d} échec(s) sur ${data.alerts.deliveries.sent30d + data.alerts.deliveries.failed30d}`}
                tone={data.alerts.deliveries.realIncidentFailed24h || data.alerts.deliveries.stuck ? "critical" : data.alerts.deliveries.failed30d ? "warning" : undefined}
                trend={<Sparkline values={data.alerts.deliveries.series30d.map((d) => d.sent)} />}
                href="#alertes"
              />
              <Kpi label="Bornes et écrans hors ligne" value={`${derived.offline}`} hint={`sur ${derived.equipped} en service`} tone={derived.offline ? "warning" : undefined} href="#alertes" />
              <Kpi
                label="Stockage"
                value={derived.storageRatio === null ? "—" : `${Math.round(derived.storageRatio * 100)} %`}
                hint={data.platform.storage.available ? `${bytes(data.platform.storage.usedBytes)} sur 250 Go` : "non mesuré"}
                tone={derived.storageRatio !== null && derived.storageRatio >= 0.95 ? "critical" : derived.storageRatio !== null && derived.storageRatio >= 0.8 ? "warning" : undefined}
                href="#plateforme"
              />
              <Kpi
                label="Crédit SMS (Brevo)"
                value={data.platform.brevo.available && data.platform.brevo.smsCredits !== null ? data.platform.brevo.smsCredits.toLocaleString("fr-CA") : "—"}
                hint={data.platform.brevo.available ? "SMS restants" : "non mesuré"}
                tone={data.platform.brevo.available && data.platform.brevo.smsCredits !== null ? (data.platform.brevo.smsCredits < 50 ? "critical" : data.platform.brevo.smsCredits < 200 ? "warning" : undefined) : undefined}
                href="#plateforme"
              />
              <Kpi label="Connexions échouées (24 h)" value={String(data.security.loginFailed24h)} hint={`pic : ${data.security.peakFailuresPerHour48h} en une heure (48 h)`} tone={data.security.peakFailuresPerHour48h >= 20 ? "critical" : data.security.loginFailed24h >= 10 ? "warning" : undefined} trend={<Sparkline values={data.security.series48h.map((h) => h.failures)} color={CHART.series[1]} />} href="#securite" />
            </div>

            <div className="cc-grid">
              {/* ── 1. À faire ─────────────────────────────────────── */}
              <Card className="cc-s4" title="À faire maintenant" subtitle="Trié par urgence. Cliquez pour agir.">
                {data.todos.length === 0 ? (
                  <div style={{ padding: "28px 0", textAlign: "center", color: CHART.good, fontWeight: 600 }}>✓ Rien à faire. Tout fonctionne.</div>
                ) : (
                  <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8, maxHeight: 520, overflowY: "auto" }}>
                    {data.todos.map((t) => {
                      const s = SEVERITY[t.severity];
                      const inner = (
                        <div style={{ display: "flex", gap: 10, padding: "9px 10px", border: `1px solid ${t.severity === "CRITICAL" ? CHART.critical : "#EEF0F2"}`, borderRadius: 6, background: t.severity === "CRITICAL" ? "#FDEDEC" : "#fff" }}>
                          <span style={{ flexShrink: 0, alignSelf: "flex-start", background: s.bg, color: s.color, borderRadius: 4, padding: "2px 7px", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>
                            <span aria-hidden="true">{s.icon}</span> {s.label}
                          </span>
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: C.text }}>{t.title}</span>
                            {t.detail && <span style={{ display: "block", fontSize: 12, color: C.muted, marginTop: 2 }}>{t.detail}</span>}
                            <span style={{ display: "block", fontSize: 11, color: C.faint, marginTop: 2 }}>{t.category}{t.href ? " · ouvrir →" : ""}</span>
                          </span>
                        </div>
                      );
                      return <li key={t.key}>{t.href ? <Link href={t.href} style={{ textDecoration: "none" }}>{inner}</Link> : inner}</li>;
                    })}
                  </ol>
                )}
              </Card>

              {/* ── 4. Alertes ─────────────────────────────────────── */}
              <Card className="cc-s4" id="alertes" title="Les alertes partent-elles vraiment ?" subtitle="SMS et courriels d’urgence (incidents et population), 30 derniers jours">
                <div className="cc-stats">
                  <Stat label="Échecs en incident réel (24 h)" value={String(data.alerts.deliveries.realIncidentFailed24h)} tone={data.alerts.deliveries.realIncidentFailed24h ? "critical" : "good"} />
                  <Stat label="Bloquées en file" value={String(data.alerts.deliveries.stuck)} tone={data.alerts.deliveries.stuck ? "critical" : "good"} />
                  <Stat label="Échecs en exercice (24 h)" value={String(data.alerts.deliveries.exerciseFailed24h)} />
                  <Stat label="Population (24 h)" value={String(data.alerts.deliveries.populationFailed24h)} tone={data.alerts.deliveries.populationFailed24h ? "warning" : undefined} />
                </div>
                <BarChart
                  ariaLabel="Alertes envoyées et en échec par jour"
                  labels={data.alerts.deliveries.series30d.map((d) => shortDay(d.day))}
                  series={[
                    { key: "sent", label: "Livrées", color: CHART.series[0], values: data.alerts.deliveries.series30d.map((d) => d.sent) },
                    { key: "failed", label: "En échec", color: CHART.critical, values: data.alerts.deliveries.series30d.map((d) => d.failed) },
                  ]}
                />
                <Legend series={[{ label: "Livrées", color: CHART.series[0] }, { label: "En échec", color: CHART.critical }]} />
                <div style={{ marginTop: 12 }}>
                  <Row label="Bornes Sentinelle hors ligne" value={`${data.alerts.kiosks.offline} / ${data.alerts.kiosks.active}`} tone={data.alerts.kiosks.offline ? "warning" : undefined} />
                  {data.alerts.kiosks.offlineList.map((k) => (
                    <div key={`${k.building}-${k.organization}`} style={{ fontSize: 12, color: C.muted, padding: "2px 0 2px 12px" }}>▸ {k.building} ({k.organization}) — vue {ago(k.lastSeenAt)}</div>
                  ))}
                  <Row label="Écrans CORO Display hors ligne" value={`${data.alerts.displays.offline} / ${data.alerts.displays.active}`} tone={data.alerts.displays.offline ? "warning" : undefined} />
                  {data.alerts.displays.offlineList.map((k, i) => (
                    <div key={i} style={{ fontSize: 12, color: C.muted, padding: "2px 0 2px 12px" }}>▸ {k.building} ({k.organization}) — vu {ago(k.lastSeenAt)}</div>
                  ))}
                  <Row label="Invitations en échec (30 j) / bloquées" value={`${data.alerts.invitations.failed30d} / ${data.alerts.invitations.stuck}`} tone={data.alerts.invitations.stuck ? "warning" : undefined} />
                  <Row label="Avis d’approbation en échec (30 j)" value={String(data.alerts.approvalNotificationsFailed30d)} />
                </div>
              </Card>

              {/* ── Tâches automatiques ───────────────────────────── */}
              <Card className="cc-s4" title="Tâches automatiques" subtitle="Dernière exécution réussie de chaque tâche du serveur">
                <div className="cc-stats">
                  <Stat label="À l’heure" value={String(derived.jobsOk)} tone="good" />
                  <Stat label="En retard ou en échec" value={String(derived.jobsBad)} tone={derived.jobsBad ? "critical" : undefined} />
                  <Stat label="Pas encore exécutées" value={String(derived.jobsWaiting)} />
                </div>
                <JobList jobs={derived.jobsToShow} />
                {derived.jobsOther.length > 0 && (
                  <details style={{ marginTop: 8 }}>
                    <summary style={{ cursor: "pointer", fontSize: 12, color: C.muted }}>Voir les {derived.jobsOther.length} autres tâches</summary>
                    <div style={{ marginTop: 6 }}>
                      <JobList jobs={derived.jobsOther} />
                    </div>
                  </details>
                )}
                <p style={{ margin: "10px 0 0", fontSize: 11, color: C.faint }}>★ tâche critique : un retard déclenche un SMS. « En attente » : pas encore exécutée depuis le dernier redémarrage.</p>
              </Card>

              {/* ── 2. Argent ──────────────────────────────────────── */}
              <Card className="cc-s6" id="argent" title="Combien CORO rapporte-t-il ?" subtitle="Abonnements, factures et offres (12 derniers mois)" action={<Link href="/admin/commercial" style={{ fontSize: 12, color: C.muted }}>Commercial →</Link>}>
                <div className="cc-stats">
                  <Stat label="Revenu mensuel récurrent" value={money(data.money.mrrMinor)} />
                  <Stat label="Factures à émettre" value={`${data.money.invoices.toIssueCount} · ${moneyCompact(data.money.invoices.toIssueMinor)}`} />
                  <Stat label="En retard" value={`${data.money.invoices.overdueCount} · ${moneyCompact(data.money.invoices.overdueMinor)}`} tone={data.money.invoices.overdueCount ? "critical" : undefined} />
                  <Stat label="À recevoir" value={moneyCompact(data.money.invoices.outstandingMinor)} />
                  <Stat label="Offres en cours (1re année)" value={`${data.money.pipeline.openProposals} · ${moneyCompact(data.money.pipeline.firstYearMinor)}`} />
                  <Stat label="Prospects actifs · convertis (90 j)" value={`${data.money.pipeline.prospectsActive} · ${data.money.pipeline.conversions90d}`} />
                </div>
                <div className="cc-two">
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: C.text, marginBottom: 4 }}>Revenu mensuel récurrent</div>
                    <LineChart ariaLabel="Évolution du revenu mensuel récurrent" labels={data.money.series12m.map((m) => shortMonth(m.month))} series={[{ key: "mrr", label: "Revenu mensuel", color: CHART.series[0], values: data.money.series12m.map((m) => m.mrrMinor / 100) }]} format={(n) => `${Math.round(n).toLocaleString("fr-CA")} $`} />
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: C.text, marginBottom: 4 }}>Facturé et encaissé par mois</div>
                    <LineChart ariaLabel="Montants facturés et encaissés par mois" area={false} labels={data.money.series12m.map((m) => shortMonth(m.month))} series={[{ key: "inv", label: "Facturé", color: CHART.series[0], values: data.money.series12m.map((m) => m.invoicedMinor / 100) }, { key: "paid", label: "Encaissé", color: CHART.series[2], values: data.money.series12m.map((m) => m.paidMinor / 100) }]} format={(n) => `${Math.round(n).toLocaleString("fr-CA")} $`} />
                    <Legend series={[{ label: "Facturé", color: CHART.series[0] }, { label: "Encaissé", color: CHART.series[2] }]} />
                  </div>
                </div>
                <div className="cc-two" style={{ marginTop: 14 }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: C.text, marginBottom: 4 }}>Renouvellements (90 jours)</div>
                    {data.money.renewals90d.length === 0 ? <div style={{ fontSize: 12, color: C.faint }}>Aucun renouvellement prévu.</div> : data.money.renewals90d.map((r) => <Row key={`${r.organizationId}-${r.at}`} label={`${r.organization} · ${new Date(r.at).toLocaleDateString("fr-CA")}`} value={`${money(r.mrrMinor)}/mois`} />)}
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: C.text, marginBottom: 4 }}>Bâtiments actifs comparés au contrat</div>
                    {!data.money.siteCompliance?.length ? <div style={{ fontSize: 12, color: C.faint }}>Aucun contrat CORO Professional actif.</div> : data.money.siteCompliance.map((x) => <Row key={x.organizationId} label={`${x.organization} · ${x.reference}`} value={`${x.activeBuildings} / ${x.contractedSites}${x.overage ? ` · +${x.overage} à facturer` : ""}`} tone={x.overage ? "critical" : "good"} />)}
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: C.text, marginBottom: 4 }}>Offres en cours</div>
                    {data.money.pipeline.proposals.length === 0 ? <div style={{ fontSize: 12, color: C.faint }}>Aucune offre ouverte.</div> : data.money.pipeline.proposals.map((p) => <Row key={p.id} label={`${p.reference} · ${p.title}`} value={`${moneyCompact(p.firstYearMinor)}${p.validUntil ? ` · jusqu’au ${new Date(p.validUntil).toLocaleDateString("fr-CA")}` : ""}`} />)}
                  </div>
                </div>
              </Card>

              {/* ── 3. Clients ─────────────────────────────────────── */}
              <Card className="cc-s6" id="clients" title="Mes clients utilisent-ils CORO ?" subtitle="Activité des conseillers et des clients, 90 derniers jours">
                <div className="cc-stats">
                  {(["ACTIF", "RALENTI", "NOUVEAU", "DÉCROCHE"] as const).map((s) => (
                    <Stat key={s} label={`Organisations : ${ORG_STATUS[s].label.toLowerCase()}`} value={String(data.clients.byStatus[s] ?? 0)} tone={s === "DÉCROCHE" && data.clients.organizations.some((o) => o.status === "DÉCROCHE" && o.relationship !== "INTERNAL") ? "critical" : s === "ACTIF" ? "good" : undefined} />
                  ))}
                </div>
                <div className="cc-two">
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: C.text, marginBottom: 4 }}>Conseillers actifs par jour</div>
                    <LineChart ariaLabel="Conseillers actifs par jour" labels={data.clients.series90d.map((d) => shortDay(d.day))} series={[{ key: "adv", label: "Conseillers actifs", color: CHART.series[0], values: data.clients.series90d.map((d) => d.activeAdvisors) }]} />
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: C.text, marginBottom: 4 }}>Activité des clients dans le portail</div>
                    <LineChart ariaLabel="Activité des clients dans le portail" area={false} labels={data.clients.series90d.map((d) => shortDay(d.day))} series={[{ key: "views", label: "Documents consultés", color: CHART.series[0], values: data.clients.series90d.map((d) => d.documentViews) }, { key: "logins", label: "Connexions clients", color: CHART.series[1], values: data.clients.series90d.map((d) => d.clientLogins) }]} />
                    <Legend series={[{ label: "Documents consultés", color: CHART.series[0] }, { label: "Connexions clients", color: CHART.series[1] }]} />
                  </div>
                </div>
              </Card>

              {/* ── Organisations ──────────────────────────────────── */}
              <Card
                className="cc-s12"
                title="Organisations"
                subtitle="Santé de chaque organisation : décroche = aucune activité depuis plus de 21 jours"
                action={
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {(["ALL", "ACTIF", "RALENTI", "NOUVEAU", "DÉCROCHE"] as const).map((f) => (
                      <button key={f} type="button" onClick={() => setOrgFilter(f)} style={{ border: `1px solid ${orgFilter === f ? C.text : C.border}`, background: orgFilter === f ? C.text : "#fff", color: orgFilter === f ? "#fff" : C.text, borderRadius: 4, padding: "3px 10px", fontSize: 12, cursor: "pointer" }}>
                        {f === "ALL" ? "Toutes" : ORG_STATUS[f].label}
                      </button>
                    ))}
                  </div>
                }
              >
                <div style={{ overflowX: "auto" }}>
                  <table className="cc-table">
                    <thead>
                      <tr>
                        <th>Organisation</th>
                        <th>État</th>
                        <th>Dernière activité conseiller</th>
                        <th>Dernière activité client</th>
                        <th className="cc-num">Conseillers actifs (30 j)</th>
                        <th className="cc-num">Consultations clients (30 j)</th>
                        <th className="cc-num">Connexions clients (90 j)</th>
                        <th className="cc-num">Projets actifs</th>
                        <th className="cc-num">Documents approuvés (90 j)</th>
                        <th className="cc-num">Bâtiments</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.clients.organizations.filter((o) => orgFilter === "ALL" || o.status === orgFilter).map((o) => (
                        <tr key={o.id}>
                          <td>
                            <Link href={`/admin/organizations/${o.id}`} style={{ color: C.text, fontWeight: 600 }}>{o.name}</Link>
                            {o.relationship === "INTERNAL" && <span style={{ marginLeft: 6, fontSize: 11, color: C.faint }}>interne</span>}
                          </td>
                          <td>
                            {o.status === "DÉCROCHE" && o.relationship === "INTERNAL" ? (
                              <span style={{ background: "#F1F3F5", color: C.muted, borderRadius: 4, padding: "2px 8px", fontSize: 11, fontWeight: 700 }}>Inactive (interne)</span>
                            ) : (
                              <span style={{ background: ORG_STATUS[o.status].bg, color: ORG_STATUS[o.status].color, borderRadius: 4, padding: "2px 8px", fontSize: 11, fontWeight: 700 }}>{ORG_STATUS[o.status].label}</span>
                            )}
                          </td>
                          <td>{ago(o.lastAdvisorActivityAt)}</td>
                          <td>{ago(o.lastClientActivityAt)}</td>
                          <td className="cc-num">{o.activeAdvisors30d}</td>
                          <td className="cc-num">{o.clientDocumentViews30d}</td>
                          <td className="cc-num">{o.clientLogins90d}</td>
                          <td className="cc-num">{o.activeProjects}</td>
                          <td className="cc-num">{o.approvedDocuments90d}</td>
                          <td className="cc-num">{o.buildings}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* ── 5. Plateforme ─────────────────────────────────── */}
              <Card className="cc-s4" id="plateforme" title="La plateforme va-t-elle bien ?" subtitle="Serveur, base, stockage, sauvegardes, Brevo, IA">
                <Row label="Version en ligne" value={data.platform.release.shortCommit ? <a href={`https://github.com/nextsolution-crypto/coro-platform/commit/${data.platform.release.commit}`} target="_blank" rel="noreferrer" style={{ color: C.text }}>{data.platform.release.shortCommit}</a> : "inconnue"} />
                <Row label="Construite le" value={dateTime(data.platform.release.builtAt)} />
                <Row label="Serveur démarré depuis" value={duration(data.platform.release.uptimeSeconds)} />
                <Row label="Mémoire du serveur d’API" value={bytes(data.platform.release.memoryRssBytes)} />
                <Row label="Base de données" value={data.platform.database.available ? bytes(data.platform.database.sizeBytes) : <Unavailable reason={data.platform.database.reason} />} />
                <div style={{ padding: "8px 0", borderBottom: "1px solid #F1F3F5" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
                    <span style={{ color: C.muted }}>Stockage des fichiers</span>
                    <span style={{ fontWeight: 600, color: C.text }}>{data.platform.storage.available ? `${bytes(data.platform.storage.usedBytes)} / 250 Go · ${data.platform.storage.objectCount.toLocaleString("fr-CA")} fichiers` : <Unavailable reason={data.platform.storage.reason} />}</span>
                  </div>
                  {data.platform.storage.available && <Gauge ratio={data.platform.storage.usedBytes / data.platform.storage.limitBytes} />}
                </div>
                <Row label="Dernière sauvegarde de la base" value={data.platform.backups.available ? `${ago(data.platform.backups.lastBackupAt)} · ${data.platform.backups.backupCount} conservée(s)` : <Unavailable reason={data.platform.backups.reason} />} />
                <Row label="Crédit Brevo (SMS · courriels)" value={data.platform.brevo.available ? `${data.platform.brevo.smsCredits ?? "—"} · ${data.platform.brevo.emailCredits ?? "—"}` : <Unavailable reason={data.platform.brevo.reason} />} />
                {(data.platform.certificates ?? []).map((cert) => (
                  <Row
                    key={cert.key}
                    label={cert.label}
                    value={
                      cert.available
                        ? `${cert.daysLeft < 0 ? "expiré" : `expire dans ${cert.daysLeft} j`} · ${new Date(cert.notAfter).toLocaleDateString("fr-CA", { dateStyle: "long" })}`
                        : <Unavailable reason={cert.reason} />
                    }
                    tone={cert.available ? (cert.daysLeft <= 14 ? "critical" : cert.daysLeft <= 60 ? "warning" : undefined) : undefined}
                  />
                ))}
                <Row label="IA : appels (30 j) · CORO AI / Sophie" value={`${data.platform.ai.calls30d} · ${data.platform.ai.coroCalls30d} / ${data.platform.ai.webCalls30d}`} />
                <Row label="IA : jetons consommés (30 j) · échecs" value={`${data.platform.ai.tokens30d.toLocaleString("fr-CA")} · ${data.platform.ai.failures30d}`} tone={data.platform.ai.failures30d > 10 ? "warning" : undefined} />
                <div style={{ marginTop: 10 }}>
                  <BarChart ariaLabel="Appels à l’IA par jour" height={120} labels={data.platform.ai.series30d.map((d) => shortDay(d.day))} series={[{ key: "coro", label: "CORO AI", color: CHART.series[0], values: data.platform.ai.series30d.map((d) => d.coroCalls) }, { key: "web", label: "Sophie (site)", color: CHART.series[1], values: data.platform.ai.series30d.map((d) => d.webCalls) }]} />
                  <Legend series={[{ label: "CORO AI", color: CHART.series[0] }, { label: "Sophie (site)", color: CHART.series[1] }]} />
                </div>
              </Card>

              {/* ── 6. Sécurité ───────────────────────────────────── */}
              <Card className="cc-s4" id="securite" title="Quelque chose d’anormal côté sécurité ?" subtitle="Connexions, double authentification, appareils, super admins">
                <div className="cc-stats">
                  <Stat label="Échecs conseillers (24 h)" value={String(data.security.platformLoginFailed24h)} />
                  <Stat label="Échecs clients (24 h)" value={String(data.security.clientLoginFailed24h)} />
                  <Stat label="Codes MFA erronés (24 h)" value={String(data.security.mfaFailed24h)} />
                  <Stat label="Nouveaux appareils (7 j)" value={String(data.security.trustedDevicesNew7d)} />
                </div>
                <div style={{ fontSize: 12, fontWeight: 600, color: C.text, marginBottom: 4 }}>Connexions échouées par heure (48 h)</div>
                <BarChart ariaLabel="Connexions échouées par heure" height={120} labels={data.security.series48h.map((h) => new Date(h.hour).toLocaleTimeString("fr-CA", { hour: "2-digit" }))} series={[{ key: "f", label: "Connexions échouées", color: CHART.series[1], values: data.security.series48h.map((h) => h.failures) }]} />
                <p style={{ fontSize: 12, color: C.muted, margin: "8px 0" }}>✓ {data.security.mfaPolicy}</p>
                {data.security.superAdmins.map((a) => <Row key={a.name} label={`Super admin : ${a.name}${a.isActive ? "" : " (inactif)"}`} value={`connexion ${ago(a.lastSessionAt)}`} />)}
              </Card>

              {/* ── Support et dernières actions ─────────────────── */}
              <Card className="cc-s4" title="Support et activité d’administration" action={<Link href="/support/console" style={{ fontSize: 12, color: C.muted }}>Support →</Link>}>
                <div className="cc-stats">
                  <Stat label="Billets ouverts" value={String(data.support.open)} />
                  <Stat label="Sans 1re réponse (délai dépassé)" value={String(data.support.overdueFirstResponse)} tone={data.support.overdueFirstResponse ? "critical" : undefined} />
                  <Stat label="Attendent depuis 24 h" value={String(data.support.waitingOnUs24h)} tone={data.support.waitingOnUs24h ? "warning" : undefined} />
                  <Stat label="Retours non lus" value={String(data.support.newFeedback)} />
                </div>
                <BarChart ariaLabel="Billets de support ouverts par jour" height={100} labels={data.support.series30d.map((d) => shortDay(d.day))} series={[{ key: "o", label: "Billets ouverts", color: CHART.series[0], values: data.support.series30d.map((d) => d.opened) }]} />
                <div style={{ fontSize: 12, fontWeight: 600, color: C.text, margin: "12px 0 4px" }}>Dernières actions d’administration</div>
                <ol style={{ listStyle: "none", margin: 0, padding: 0, maxHeight: 220, overflowY: "auto" }}>
                  {data.security.recentAdminActions.map((a) => (
                    <li key={a.id} title={a.action} style={{ display: "flex", gap: 10, fontSize: 12, padding: "4px 0", borderBottom: "1px solid #F1F3F5" }}>
                      <span style={{ color: C.faint, whiteSpace: "nowrap" }}>{ago(a.createdAt)}</span>
                      <span style={{ color: C.text }}>{describeAction(a)}</span>
                    </li>
                  ))}
                </ol>
              </Card>
            </div>

            <nav aria-label="Accès rapide" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 20 }}>
              {[
                ["Organisations", "/admin/organizations"],
                ["Carte des bâtiments", "/admin/map"],
                ["Commercial", "/admin/commercial"],
                ["Catalogue des fonctions", "/admin/product-catalog"],
                ["Mesure de l’usage", "/admin/metering"],
                ["Support", "/support/console"],
              ].map(([label, href]) => (
                <Link key={href} href={href} style={{ border: `1px solid ${C.border}`, background: "#fff", borderRadius: 4, padding: "6px 12px", fontSize: 13, color: C.text, textDecoration: "none" }}>
                  {label}
                </Link>
              ))}
            </nav>
          </>
        )}
      </div>
      {watchOpen && <WatchPanel onClose={() => setWatchOpen(false)} />}
    </AppLayout>
  );
}
